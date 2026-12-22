/* ─── 월급 ───
   달마다 같은 사람에게 같은 돈이 나간다. 행사 정산처럼 매번 표를
   새로 짤 일이 아니라, 명단을 한 번 적어 두고 달마다 「만들기」를
   누르는 자리다.

   만들어진 것은 사람마다 한 장씩인 지출결의서다. 처음에는 결재와
   지급을 문서마다 열어서 하게 뒀는데, 사람 수만큼 같은 일을 되풀이하게
   됐다 (2026-12-22, 현빈님 지적). 그래서 PayrollBatch 가 한 번에 한다. */

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useCollection, useDoc } from '../../hooks/useCollection'
import { usePeople, useRoles } from '../../hooks/useOrg'
import { useAuth } from '../../services/auth'
import { put } from '../../services/docs'
import { paths } from '../../routes/paths'
import { DOC_STATUS_LABEL, docStatus, type Doc } from '../docs/doc'
import { accountingUids } from '../docs/line'
import { payState } from '../acct/pay'
import { won } from '../format'
import { expTotal } from '../docs/preview'
import { PayrollBatch } from './PayrollBatch'
import {
  dropRow,
  newPayrollBody,
  payOnOf,
  payrollDocId,
  payrollDue,
  payrollLines,
  payrollTodo,
  payrollTotal,
  setRow,
  thisYm,
  ymLabel,
  ymShift,
  PAY_DAY_DEF,
  type PayrollConf,
  type PayrollLine,
} from './payroll'

function Tile({ k, v, s, hot }: { k: string; v: string; s?: string; hot?: boolean }) {
  return (
    <div className={hot ? 'tile hot' : 'tile'}>
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      {s ? <div className="s">{s}</div> : null}
    </div>
  )
}

/** 한 줄이 지금 어디까지 왔는가. 문서가 없으면 아직 안 선 것이다. */
function lineState(l: PayrollLine): { t: string; pill: string } {
  if (!l.doc) return { t: '아직 안 만듦', pill: 'draft' }
  if (payState(l.doc) === 'paid') return { t: '지급 완료', pill: 'paid' }
  const st = docStatus(l.doc)
  return { t: DOC_STATUS_LABEL[st] ?? '진행 중', pill: st }
}

export function PayrollTab({ canEdit }: { canEdit: boolean }) {
  const { session } = useAuth()
  const uid = session?.user.id ?? ''
  const roles = useRoles()
  const people = usePeople()
  const { rows: docs } = useCollection<Doc>('docs')
  const conf = useDoc<PayrollConf>('config', 'payroll')
  const [sp, setSp] = useSearchParams()

  const [payOn, setPayOn] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const ym = sp.get('ym') || thisYm()
  const lines = payrollLines(conf, people, docs, ym)
  const due = payrollDue(lines)
  const todo = payrollTodo(lines)
  const total = payrollTotal(lines)
  /* 이미 만든 문서가 있으면 거기 적힌 날이 먼저다. 기본값으로 돌아가면
     당겨서 만든 달이 화면에서만 다시 25일로 보인다. */
  const madeOn = String(due.find((l) => l.doc)?.doc?.dueDate ?? '')
  const on = payOn || madeOn || payOnOf(ym, conf?.day ?? PAY_DAY_DEF)
  const noAcct = due.filter((l) => l.noAcct)
  const madeN = due.filter((l) => l.doc).length
  const paidN = due.filter((l) => l.doc && payState(l.doc) === 'paid').length

  function goYm(next: string) {
    const q = new URLSearchParams(sp)
    q.set('ym', next)
    setSp(q, { replace: true })
    setPayOn('')
    setMsg('')
  }

  /** 아직 안 선 사람 것만 만든다. 문서 id 가 달·사람으로 정해져 있어서
   *  두 번 눌러도 같은 자리에 다시 쓸 뿐 두 장이 되지 않는다. */
  async function make() {
    setErr('')
    setMsg('')
    if (!todo.length) return
    setBusy(true)
    try {
      const acc = accountingUids(roles)[0]
      const ceo = Object.keys(roles).find((u) => roles[u] === 'ceo')
      for (const l of todo) {
        await put(
          'docs',
          payrollDocId(ym, l.pid),
          newPayrollBody(l, { ym, payOn: on, uid, accountingUid: acc, ceoUid: ceo }),
        )
      }
      setMsg(
        `${ymLabel(ym)} 급여 ${todo.length}장을 만들었습니다. ` +
          '아래에서 한 번에 결재를 올려주세요.',
      )
    } catch (e) {
      setErr(e instanceof Error ? e.message : '만들지 못했습니다')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            marginBottom: 12,
          }}
        >
          <button className="btn sm" onClick={() => goYm(ymShift(ym, -1))} aria-label="지난달">
            ◀
          </button>
          <h2 style={{ margin: 0 }}>{ymLabel(ym)} 급여</h2>
          <button className="btn sm" onClick={() => goYm(ymShift(ym, 1))} aria-label="다음달">
            ▶
          </button>
          {ym === thisYm() ? null : (
            <button className="btn sm" onClick={() => goYm(thisYm())}>
              이번 달로
            </button>
          )}
        </div>

        <div className="tiles">
          <Tile k="대상" v={`${due.length}명`} s={due.length ? '' : '명단이 비어 있습니다'} />
          <Tile k="합계" v={won(total)} />
          <Tile k="문서" v={`${madeN} / ${due.length}장`} hot={Boolean(todo.length)} />
          <Tile k="지급" v={`${paidN} / ${due.length}건`} />
        </div>

        <div className="row2" style={{ marginTop: 14 }}>
          <div className="field">
            <label htmlFor="prOn">지급 예정일</label>
            <input
              id="prOn"
              type="date"
              value={on}
              onChange={(e) => setPayOn(e.target.value)}
              disabled={!canEdit}
            />
            {/* 25일이 성탄절이라 24일에 보냈다. 빨간날은 ERP 가 모른다 —
                주말만 당겨 주면 「알아서 해 준다」로 읽혀서 설날을 놓친다. */}
            <p className="hint" style={{ margin: '6px 0 0' }}>
              매달 {conf?.day ?? PAY_DAY_DEF}일이 기본입니다. 주말이나 빨간날이면 직접
              당겨주세요 — 공휴일은 ERP가 모릅니다.
            </p>
          </div>
          <div className="field">
            <label>문서 만들기</label>
            <button
              className="btn primary"
              onClick={() => void make()}
              disabled={!canEdit || busy || !todo.length}
            >
              {busy
                ? '만드는 중…'
                : todo.length
                  ? `${ymLabel(ym)} 급여 ${todo.length}장 만들기`
                  : due.length
                    ? '이번 달 것은 다 만들었습니다'
                    : '명단이 비어 있습니다'}
            </button>
            <p className="hint" style={{ margin: '6px 0 0' }}>
              작성중으로 섭니다. 올리는 것은 사람이 합니다.
            </p>
          </div>
        </div>

        {noAcct.length ? (
          <div className="note n-warn">
            <b>계좌가 없는 사람이 {noAcct.length}명 있습니다</b> —{' '}
            {noAcct.map((l) => l.name || '(이름 없음)').join(', ')}. 문서는 만들 수 있지만
            받는 계좌 칸이 빈 채로 굳습니다. <Link to={paths.people()}>명부</Link>에 먼저
            넣어주세요.
          </div>
        ) : null}
        {msg ? <div className="note n-info">{msg}</div> : null}
        {err ? <div className="note n-bad">{err}</div> : null}
      </section>

      {/* 달을 옮기면 펼쳐 둔 확인 칸도 닫는다. */}
      <PayrollBatch key={ym} ym={ym} docs={due.flatMap((l) => (l.doc ? [l.doc] : []))} />

      <section className="card">
        <h2>이번 달 명단</h2>
        {!lines.length ? (
          <div className="empty" style={{ padding: '24px 8px' }}>
            월급 받는 사람이 아직 없습니다. 아래에서 넣어주세요.
          </div>
        ) : (
          <div className="scroll">
            <table className="ptable">
              <thead>
                <tr>
                  <th>이름</th>
                  <th className="num">월액</th>
                  <th>받을 곳</th>
                  <th>문서</th>
                  <th>전업</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const s = lineState(l)
                  return (
                    <tr key={l.pid} style={l.off || l.gone ? { opacity: 0.55 } : undefined}>
                      <td>
                        <b>{l.name || '(이름 없음)'}</b>
                        {l.off ? <span className="hint"> · 이번 달 거름</span> : null}
                        {l.gone ? <span className="hint"> · 명부에 없음</span> : null}
                      </td>
                      <td className="num" style={{ fontFamily: 'var(--font-num)' }}>
                        {won(l.amt)}
                        {/* 문서를 만든 뒤 명단을 고치면 둘이 갈린다.
                            나가는 돈은 문서에 적힌 쪽이다. */}
                        {l.doc && expTotal(l.doc) !== l.amt ? (
                          <div style={{ color: 'var(--warn)', fontSize: 12 }}>
                            문서에는 {won(expTotal(l.doc))}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        {l.noAcct ? (
                          <span style={{ color: 'var(--warn)' }}>계좌 없음</span>
                        ) : (
                          `${l.bank} ${l.acct}`
                        )}
                      </td>
                      <td>
                        {l.doc ? (
                          <Link
                            className={`pill p-${s.pill}`}
                            style={{ textDecoration: 'none' }}
                            to={paths.doc(l.doc.id)}
                          >
                            {s.t}
                          </Link>
                        ) : (
                          <span style={{ color: 'var(--muted)' }}>{s.t}</span>
                        )}
                      </td>
                      <td style={{ color: 'var(--muted)' }}>
                        {l.since ? ymLabel(l.since) + '부터' : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canEdit ? <RosterEdit conf={conf} /> : null}
    </div>
  )
}

/** 월액 한 칸. 치는 동안은 여기서만 들고 있다가 칸을 벗어나거나 엔터를
 *  칠 때 한 번 저장한다. 글자마다 저장하면 고치려고 지운 순간 0원이
 *  명단에 적힌다. 비었거나 0이면 저장하지 않고 원래 값으로 돌린다. */
function AmtInput({
  value,
  label,
  onSave,
}: {
  value: number
  label: string
  onSave: (n: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)

  function commit() {
    if (draft === null) return
    const n = Number(draft)
    if (n > 0 && n !== value) onSave(n)
    setDraft(null)
  }

  const shown = draft === null ? String(value) : draft
  return (
    <span className="amt">
      <input
        inputMode="numeric"
        aria-label={label}
        value={shown ? Number(shown).toLocaleString('ko-KR') : ''}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
        }}
      />
      원
    </span>
  )
}

/* ── 명단 고치기 ──
   금액과 이름은 코드에 없다. 저장소가 공개라서 설정에만 둔다. */
function RosterEdit({ conf }: { conf: PayrollConf | undefined }) {
  const people = usePeople()
  const [pid, setPid] = useState('')
  const [amt, setAmt] = useState('')
  const [since, setSince] = useState('')
  const [err, setErr] = useState('')

  const rows = conf?.rows ?? []
  const onList = new Set(rows.map((r) => r.pid))
  const pickable = Object.values(people)
    .filter((p) => !onList.has(p.id))
    .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), 'ko'))

  async function save(next: PayrollConf) {
    await put('config', 'payroll', { ...next, updatedAt: new Date().toISOString() })
  }

  async function add() {
    const n = Number(amt)
    if (!pid) {
      setErr('사람을 골라주세요')
      return
    }
    if (!Number.isFinite(n) || n <= 0) {
      setErr('월액을 넣어주세요')
      return
    }
    setErr('')
    await save(setRow(conf, { pid, amt: Math.round(n), ...(since ? { since } : {}) }))
    setPid('')
    setAmt('')
    setSince('')
  }

  return (
    <section className="card">
      <h2>월급 명단</h2>
      <p className="hint">
        여기 적힌 사람에게 달마다 월급이 나갑니다. 금액과 이름은 코드에 넣지 않습니다 —
        저장소가 공개라서입니다. 명단을 고치는 것과 실제로 나가는 것은 다릅니다. 나가는
        것은 문서를 만들고 대표까지 결재가 끝나야 합니다.
      </p>

      {rows.length ? (
        <ul className="proster">
          {rows.map((r) => {
            const name = people[r.pid]?.name || '(명부에 없음)'
            return (
              <li key={r.pid} className={r.off ? 'off' : undefined}>
                <div className="who">
                  <b>{name}</b>
                  {r.since ? <small>{ymLabel(r.since)}부터</small> : null}
                </div>
                <AmtInput
                  value={r.amt}
                  label={`${name} 월액`}
                  onSave={(n) => void save(setRow(conf, { pid: r.pid, amt: n }))}
                />
                <label className="give">
                  <input
                    className="chk"
                    type="checkbox"
                    checked={!r.off}
                    onChange={(e) =>
                      void save(setRow(conf, { pid: r.pid, amt: r.amt, off: !e.target.checked }))
                    }
                  />
                  지급
                </label>
                {/* 빼면 전업 선언한 달도 같이 사라진다. 잠시 안 줄
                    거면 「지급」을 꺼 두는 쪽이 기록이 남는다. */}
                <button
                  className="btn sm"
                  aria-label={`${name} 명단에서 빼기`}
                  onClick={() => {
                    if (confirm(`${name}님을 명단에서 뺄까요?`)) void save(dropRow(conf, r.pid))
                  }}
                >
                  빼기
                </button>
              </li>
            )
          })}
        </ul>
      ) : null}

      <h3 className="edh">사람 넣기</h3>
      <div className="row3">
        <div className="field">
          <label htmlFor="prWho">사람</label>
          <select id="prWho" value={pid} onChange={(e) => setPid(e.target.value)}>
            <option value="">고르세요</option>
            {pickable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name || '(이름 없음)'}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="prAmt">월액</label>
          <input
            id="prAmt"
            type="number"
            value={amt}
            onChange={(e) => setAmt(e.target.value)}
            placeholder="원"
          />
        </div>
        <div className="field">
          <label htmlFor="prSince">전업 선언한 달</label>
          <input
            id="prSince"
            type="month"
            value={since}
            onChange={(e) => setSince(e.target.value)}
          />
          <p className="hint" style={{ margin: '6px 0 0' }}>
            기록용입니다. 언제부터 받았는지를 나중에 찾을 수 있게.
          </p>
        </div>
      </div>
      {err ? <div className="note n-bad">{err}</div> : null}
      <div className="actions" style={{ marginTop: 10 }}>
        <button className="btn" onClick={() => void add()}>
          명단에 넣기
        </button>
      </div>

    </section>
  )
}
