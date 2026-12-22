/* 이번 달 월급을 한 번에 올리고, 승인하고, 지급한다.
   지금 이 사람이 할 수 있는 일만 보인다. 누르기 전에 누구에게 얼마가
   어디로 가는지를 문서에 적힌 그대로 한자리에 펼쳐 보여 준다. */

import { useState } from 'react'
import { useCollection, useDoc } from '../../hooks/useCollection'
import { nameOfWith, useMembers, useRoles } from '../../hooks/useOrg'
import { useNotify } from '../../hooks/useNotif'
import { useAuth } from '../../services/auth'
import { patch } from '../../services/docs'
import { payExpense } from '../acct/payActions'
import { accountingUids } from '../docs/line'
import { expTotal } from '../docs/preview'
import type { Doc } from '../docs/doc'
import type { SlackConf } from '../slack/conf'
import { here, slackSay } from '../slack/send'
import { today, won } from '../format'
import type { Bank, LedgerRow } from '../../types/db'
import {
  moveTells,
  paidTell,
  payable,
  planApprove,
  planSubmit,
  sumOf,
  type BatchTell,
  type PlanRow,
  type TellCtx,
} from './batch'

type Ask = 'submit' | 'approve' | 'pay' | null

function List({ docs }: { docs: Doc[] }) {
  return (
    <div className="scroll" style={{ margin: '10px 0' }}>
      <table className="ptable narrow">
        <tbody>
          {docs.map((d) => (
            <tr key={d.id}>
              <td>
                <b>{String(d.payee ?? '')}</b>
              </td>
              <td>
                {String(d.payeeBank ?? '')} {String(d.payeeAcct ?? '')}
              </td>
              <td className="num" style={{ fontFamily: 'var(--font-num)' }}>
                {won(expTotal(d))}
              </td>
            </tr>
          ))}
          <tr>
            <th colSpan={2}>합계</th>
            <th className="num" style={{ fontFamily: 'var(--font-num)' }}>
              {won(sumOf(docs))}
            </th>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

export function PayrollBatch({ ym, docs }: { ym: string; docs: Doc[] }) {
  const { session, me } = useAuth()
  const uid = session?.user.id ?? ''
  const isAdmin = me?.role === 'admin'
  const members = useMembers()
  const roles = useRoles()
  const slack = useDoc<SlackConf>('config', 'slack') ?? {}
  const notify = useNotify()
  const { rows: allDocs } = useCollection<Doc>('docs')
  const { rows: banks } = useCollection<Bank>('banks')
  const { byId: ledgerById } = useCollection<LedgerRow>('ledger')

  const [ask, setAsk] = useState<Ask>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [on, setOn] = useState(today())
  const [bank, setBank] = useState('')
  const [memo, setMemo] = useState('')

  const now = new Date().toISOString()
  const submit = planSubmit(docs, { uid, isAdmin, now })
  const approve = planApprove(docs, { uid, now, all: allDocs })
  /* 지급은 통장을 열어 송금한 사람이 누른다. 문서 화면과 같은 규칙이다. */
  const pay = roles[uid] === 'accounting' || isAdmin ? payable(docs) : []
  const bankName = banks.find((b) => b.id === bank)?.name ?? ''

  const ctx: TellCtx = {
    ym,
    me: me?.name || '누군가',
    nameOf: (u) => nameOfWith(members, u) || '알 수 없음',
    mailOf: (u) => members[u]?.email ?? '',
    accountingUids: accountingUids(roles),
    here: here(),
  }

  function tell(t: BatchTell) {
    void slackSay(slack, t.kind, t.say, { topic: 'doc' })
    notify(t.to, t.text, '', { v: 'payroll', uid: ym })
  }

  /** 차례대로 쓴다. 중간에 멈추면 어디까지 됐는지를 말한다. */
  async function each<T>(
    items: T[],
    title: (x: T) => string,
    fn: (x: T) => Promise<void>,
  ): Promise<T[]> {
    const ok: T[] = []
    for (const x of items) {
      try {
        await fn(x)
        ok.push(x)
      } catch (e) {
        const why = e instanceof Error ? e.message : '저장하지 못했습니다'
        setErr(
          `${items.length}장 중 ${ok.length}장까지 됐고 「${title(x)}」에서 멈췄습니다 — ${why}. ` +
            '그 문서를 열어 어디까지 기록됐는지 확인해주세요.',
        )
        break
      }
    }
    return ok
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setErr('')
    setMsg('')
    try {
      await fn()
    } finally {
      setBusy(false)
      setAsk(null)
    }
  }

  async function move(rows: PlanRow[], verb: '올렸습니다' | '승인했습니다') {
    const ok = await each(
      rows,
      (r) => r.title,
      (r) => patch<Doc>('docs', r.id, r.patch),
    )
    if (!ok.length) return
    moveTells(ok.map((r) => r.after), verb, ctx, slack).forEach(tell)
    setMsg(`${ok.length}장을 ${verb}`)
  }

  async function doPay() {
    const ok = await each(
      pay,
      (d) => String(d.title ?? ''),
      async (d) => {
        await payExpense(d, {
          on,
          memo,
          bank,
          uid,
          ledger: ledgerById as Map<string, LedgerRow>,
        })
      },
    )
    if (!ok.length) return
    tell(paidTell(ok, { on, bank: bankName }, ctx, slack))
    setMsg(
      bank
        ? `${ok.length}건을 지급 완료로 적고 장부에도 ${ok.length}줄 넣었습니다`
        : `${ok.length}건을 지급 완료로 적었습니다. 통장을 안 골라서 장부에는 줄이 없습니다 — 장부에서 직접 넣어주세요.`,
    )
  }

  const nothing = !submit.go.length && !submit.stop.length && !approve.go.length && !pay.length
  if (nothing && !msg && !err) return null

  const cancel = (
    <button className="btn" disabled={busy} onClick={() => setAsk(null)}>
      취소
    </button>
  )

  return (
    <section className="card">
      <h2>한 번에 처리</h2>

      {submit.go.length ? (
        ask === 'submit' ? (
          <>
            <List docs={submit.go.map((r) => r.after)} />
            <div className="actions">
              <button
                className="btn primary"
                disabled={busy}
                onClick={() => void run(() => move(submit.go, '올렸습니다'))}
              >
                {busy ? '올리는 중…' : `${submit.go.length}장 결재 올리기`}
              </button>
              {cancel}
            </div>
            {submit.go.some((r) => r.after.steps?.[0]?.state === 'approved') ? (
              <p className="hint">기안 도장도 같이 찍히고, 바로 다음 사람 차례가 됩니다.</p>
            ) : null}
          </>
        ) : (
          <div className="actions">
            <button className="btn primary" onClick={() => setAsk('submit')}>
              {submit.go.length}장 한 번에 결재 올리기
            </button>
          </div>
        )
      ) : null}

      {submit.stop.length ? (
        <div className="note n-warn">
          <b>못 올리는 문서가 {submit.stop.length}장 있습니다.</b>
          {submit.stop.map((s) => (
            <div key={s.id}>
              {s.title} — {s.why}
            </div>
          ))}
        </div>
      ) : null}

      {approve.go.length ? (
        ask === 'approve' ? (
          <>
            <List docs={approve.go.map((r) => r.after)} />
            <div className="actions">
              <button
                className="btn primary"
                disabled={busy}
                onClick={() => void run(() => move(approve.go, '승인했습니다'))}
              >
                {busy ? '승인하는 중…' : `${approve.go.length}장 승인`}
              </button>
              {cancel}
            </div>
            <p className="hint">돌려보낼 것이 있으면 아래 명단에서 그 문서를 열어 반려해주세요.</p>
          </>
        ) : (
          <div className="actions" style={{ marginTop: 8 }}>
            <button className="btn primary" onClick={() => setAsk('approve')}>
              {approve.go.length}장 한 번에 승인
            </button>
          </div>
        )
      ) : null}

      {pay.length ? (
        ask === 'pay' ? (
          <>
            <List docs={pay} />
            <div className="row3">
              <div className="field">
                <label htmlFor="pbOn">이체일</label>
                <input id="pbOn" type="date" value={on} onChange={(e) => setOn(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="pbBank">나간 통장</label>
                <select id="pbBank" value={bank} onChange={(e) => setBank(e.target.value)}>
                  <option value="">— 장부에 안 넣음 —</option>
                  {banks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="pbMemo">지급 메모 (선택)</label>
                <input id="pbMemo" value={memo} onChange={(e) => setMemo(e.target.value)} />
              </div>
            </div>
            <div className="note n-warn" style={{ margin: '0 0 12px' }}>
              <b>{pay.length}건을 모두 송금한 뒤에</b> 눌러주세요. 한 번 기록하면 되돌릴 수
              없습니다. 장부에는 사람마다 한 줄씩 들어갑니다.
            </div>
            <div className="actions">
              <button
                className="btn danger"
                disabled={busy || !on}
                onClick={() => void run(doPay)}
              >
                {busy ? '적는 중…' : `${pay.length}건 지급 완료로 기록`}
              </button>
              {cancel}
            </div>
          </>
        ) : (
          <div className="actions" style={{ marginTop: 8 }}>
            <button className="btn primary" onClick={() => setAsk('pay')}>
              {pay.length}건 한 번에 지급 처리
            </button>
          </div>
        )
      ) : null}

      {msg ? <div className="note n-info">{msg}</div> : null}
      {err ? <div className="note n-bad">{err}</div> : null}
    </section>
  )
}
