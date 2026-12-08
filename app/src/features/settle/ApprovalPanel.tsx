import { useState } from 'react'
import { useAuth } from '../../services/auth'
import { useCollection } from '../../hooks/useCollection'
import { useRoles, useMembers, usePeople, nameOfWith } from '../../hooks/useOrg'
import { progress, type ApprovalRec } from './progress'
import { logApproval, markPaid, fixLedger, ledIdBySrc, whTotalOf } from './actions'
import { compute } from './compute'
import { won, today } from '../format'
import type { MbEvent, LedgerRow, Bank, Member, Person } from '../../types/db'

/** 정산표에 이름이 올라 있고 ERP 계정이 연결된 사람들.
 *  명부에만 있고 계정이 없는 사람은 누를 방법이 없으니 안 센다. */
function confirmUidsOf(
  ev: MbEvent,
  people: Record<string, Person & { uid?: string }>,
  members: Record<string, Member>,
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const m of ev.members ?? []) {
    const pr = m.pid ? people[m.pid] : undefined
    const u = pr?.uid && members[pr.uid] ? pr.uid : ''
    if (u && !seen.has(u)) {
      seen.add(u)
      out.push(u)
    }
  }
  return out
}

export function ApprovalPanel({ ev }: { ev: MbEvent }) {
  const { session, me } = useAuth()
  const uid = session?.user.id ?? ''
  const roles = useRoles()
  const members = useMembers()
  const people = usePeople()
  const { rows: apprRows } = useCollection<ApprovalRec & { id: string }>('approvals')
  const { byId: ledger } = useCollection<LedgerRow>('ledger')
  const { rows: banks } = useCollection<Bank>('banks')

  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [payOn, setPayOn] = useState(today())
  const [payBank, setPayBank] = useState('')
  const [fixBank, setFixBank] = useState('')

  const mine = apprRows.filter((a) => a.eventId === ev.id)
  const confirmUids = confirmUidsOf(ev, people, members)
  const p = progress(ev, { roles, approvals: mine, confirmUids })
  const c = compute(ev)

  const myRole = roles[uid]
  const isAcc = myRole === 'accounting' || me?.role === 'admin'
  const isCeo = myRole === 'ceo' || me?.role === 'admin'
  const iConfirm = confirmUids.includes(uid)
  const didAcc = mine.some((a) => a.kind === 'accounting' && a.uid === uid)
  const didConf = mine.some((a) => a.kind === 'confirm' && a.uid === uid)

  const name = (u: string) => nameOfWith(members, u) || '이름 없음'

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setErr('')
    try {
      await fn()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const inLedger = Boolean(ledIdBySrc(ledger, `ev:${ev.id}`))
  const sortedBanks = [...banks].sort((a, b) =>
    (a.name ?? '').localeCompare(b.name ?? ''),
  )

  return (
    <section className="card">
      <h2>결재</h2>

      <div className="steps">
        <Step n={1} state={p.accDone ? 'done' : 'now'} title="회계 승인">
          {p.small
            ? `지급 대상이 ${p.payees}명이라 회계 한 명만 보면 됩니다`
            : `회계 ${p.acc.length}명 전원`}
          {` · ${p.okAcc.length}/${p.accNeed}`}
          {p.okAcc.length ? ` — ${p.okAcc.map(name).join(', ')}` : ''}
        </Step>

        <Step
          n={2}
          state={p.confirmDone ? 'done' : p.accDone ? 'now' : ''}
          title="팀원 확인"
        >
          {p.need.length
            ? `${p.okConf.length}/${p.need.length} · 과반 ${p.confirmNeed}명이면 넘어갑니다`
            : '계정이 연결된 사람이 없습니다'}
          {p.missConf.length ? ` — 아직 ${p.missConf.map(name).join(', ')}` : ''}
          {p.noAcct ? ` · 계정 없는 분 ${p.noAcct}명` : ''}
        </Step>

        <Step
          n={3}
          state={p.ceoDone ? 'done' : p.confirmDone ? 'now' : ''}
          title="대표 최종결재"
        >
          {p.ceoDone ? '끝났습니다' : '회계와 팀원 확인이 끝나면 열립니다'}
        </Step>

        <Step
          n={4}
          state={ev.status === 'paid' ? 'done' : p.ceoDone ? 'now' : ''}
          title="지급"
        >
          {ev.status === 'paid'
            ? `${ev.paidOn ?? '—'} 이체 · ${won(c.payTotal)}`
            : `${won(c.payTotal)} 예정`}
        </Step>
      </div>

      <div className="acts" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        {isAcc && !didAcc && ev.status === 'submitted' ? (
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => void run(() => logApproval(ev.id, 'accounting', uid))}
          >
            회계 승인
          </button>
        ) : null}

        {iConfirm && !didConf ? (
          <button
            className="btn"
            disabled={busy}
            onClick={() => void run(() => logApproval(ev.id, 'confirm', uid))}
          >
            내 금액 확인했습니다
          </button>
        ) : null}

        {isCeo && p.accDone && !p.ceoDone && ev.status === 'submitted' ? (
          <button
            className="btn primary"
            disabled={busy}
            onClick={() =>
              void run(() =>
                logApproval(
                  ev.id,
                  'ceo',
                  uid,
                  /* 과반만 넘어도 단추가 열린다. 확인 안 한 사람은
                     넘어갔든 아니든 이름이 기록에 남아야 한다. */
                  p.missConf.length
                    ? `팀원 확인 ${p.missConf.length}명 미확인 — ${p.missConf.map(name).join(', ')}`
                    : '',
                ),
              )
            }
          >
            최종결재
          </button>
        ) : null}
      </div>

      {/* ── 지급 처리 ── */}
      {isAcc && p.status === 'approved' ? (
        <div style={{ marginTop: 14, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>지급 처리</div>
          <div className="field">
            <label htmlFor="payOn">이체일</label>
            <input
              id="payOn"
              type="date"
              value={payOn}
              onChange={(e) => setPayOn(e.target.value)}
            />
          </div>
          {sortedBanks.length ? (
            <div className="field">
              <label htmlFor="payBank">나간 통장</label>
              <select
                id="payBank"
                value={payBank}
                onChange={(e) => setPayBank(e.target.value)}
              >
                <option value="">— 장부에 안 넣음 —</option>
                {sortedBanks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="note n-info" style={{ fontSize: 12.5 }}>
              통장이 하나도 없어서 장부에 넣을 수가 없습니다. 통장을 먼저
              등록하시면 여기서 같이 들어갑니다.
            </div>
          )}
          <div className="note n-info" style={{ fontSize: 12.5, marginTop: 8 }}>
            실지급 {won(c.payTotal)} · 원천세 {won(whTotalOf(ev))}은 회사가
            부담하고 다음 달에 따로 신고합니다.
          </div>
          <button
            className="btn primary"
            style={{ marginTop: 10 }}
            disabled={busy}
            onClick={() =>
              void run(() =>
                markPaid(ev, {
                  on: payOn,
                  bank: payBank,
                  withheld: false,
                  uid,
                  ledger,
                }),
              )
            }
          >
            지급 완료로 기록
          </button>
        </div>
      ) : null}

      {/* ─── 장부 누락 ───
          통장을 안 고르고 지급하면 돈은 나갔는데 장부에는 줄이 없다.
          지금이라도 넣을 수 있게 둔다. */}
      {ev.status === 'paid' && !inLedger ? (
        sortedBanks.length ? (
          <div className="note n-warn" style={{ margin: '14px 0 0' }}>
            <b>이 정산은 회계장부에 안 들어갔습니다.</b>
            <br />
            지급할 때 나간 통장을 안 골라서 장부에 줄이 생기지 않았습니다. 돈은
            나갔으니 지금이라도 넣어주세요.
            {isAcc ? (
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  marginTop: 10,
                }}
              >
                <select
                  value={fixBank}
                  onChange={(e) => setFixBank(e.target.value)}
                  style={{ width: 170 }}
                >
                  <option value="">나간 통장 고르기</option>
                  {sortedBanks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() =>
                    void run(() => fixLedger(ev, { bank: fixBank, ledger }))
                  }
                >
                  장부에 넣기
                </button>
                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                  {ev.paidOn ?? '—'} 출금 {won(c.payTotal)}
                </span>
              </div>
            ) : (
              <div style={{ marginTop: 8, fontSize: 12.5 }}>
                회계 담당자가 넣을 수 있습니다.
              </div>
            )}
          </div>
        ) : (
          <div className="note n-info" style={{ margin: '14px 0 0', fontSize: 12.5 }}>
            회계장부에는 아직 안 들어갔습니다. 통장을 등록하면 이 화면에서 바로
            넣을 수 있습니다.
          </div>
        )
      ) : null}

      {err ? (
        <div className="note n-bad" style={{ marginTop: 10 }}>
          {err}
        </div>
      ) : null}

      {/* ── 기록 ── */}
      {mine.length ? (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 6 }}>
            기록
          </div>
          <ul className="log">
            {[...mine]
              .sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))
              .map((a) => (
                <li key={a.id}>
                  {String(a.at ?? '').slice(0, 10)} · {name(a.uid)} ·{' '}
                  {{ accounting: '회계 승인', confirm: '팀원 확인', ceo: '최종결재', paid: '지급' }[
                    a.kind
                  ] ?? a.kind}
                  {(a as { note?: string }).note
                    ? ` — ${(a as { note?: string }).note}`
                    : ''}
                </li>
              ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

/** 결재 단계 한 줄. 모양은 기존 ERP 의 .step 을 그대로 쓴다. */
function Step({
  n,
  state,
  title,
  children,
}: {
  n: number
  state: 'done' | 'now' | ''
  title: string
  children?: React.ReactNode
}) {
  return (
    <div className={`step${state ? ' ' + state : ''}`}>
      <span className="dot">{state === 'done' ? '✓' : n}</span>
      <div style={{ minWidth: 0 }}>
        <div className="t">{title}</div>
        <div className="m">{children}</div>
      </div>
    </div>
  )
}
