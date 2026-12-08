import { Navigate, NavLink, useParams, useSearchParams } from 'react-router-dom'
import { useCollection } from '../hooks/useCollection'
import { reportTabs, paths, type ReportTab } from '../routes/paths'
import { whRows, whPeople, whDue } from '../features/report/withholding'
import { filterLedger, sumLedger, ledgerMonths, type LedRowFull } from '../features/acct/ledger'
import { won, thisMonth } from '../features/format'
import type { MbEvent, Person } from '../types/db'

const LABEL: Record<ReportTab, string> = {
  pl: '손익',
  wh: '원천세 · 지급명세서',
}

export function ReportPage() {
  const { tab } = useParams<{ tab: string }>()
  const ok = (reportTabs as readonly string[]).includes(tab ?? '')
  const t = tab as ReportTab
  if (!ok) return <Navigate to={paths.report()} replace />

  return (
    <div className="stack">
      <div className="tabs" style={{ margin: '0 0 14px' }}>
        {reportTabs.map((k) => (
          <NavLink key={k} to={paths.report(k)} aria-pressed={t === k ? 'true' : 'false'}>
            {LABEL[k]}
          </NavLink>
        ))}
      </div>
      {t === 'pl' ? <PlTab /> : <WhTab />}
    </div>
  )
}

/** 달마다 들어온 돈과 나간 돈. 통장 이동은 빼고 센다. */
function PlTab() {
  const { rows: ledger } = useCollection<LedRowFull>('ledger')
  const months = ledgerMonths(ledger)

  if (!months.length) {
    return (
      <section className="card">
        <div className="empty">
          <strong>아직 볼 게 없습니다</strong>
          장부에 거래가 쌓이면 달마다 남았는지 밑졌는지 나옵니다.
        </div>
      </section>
    )
  }

  const rows = months.map((m) => {
    const s = sumLedger(filterLedger(ledger, { month: m }))
    return { m, ...s, bal: s.inSum - s.outSum }
  })
  const T = rows.reduce(
    (a, r) => ({ inSum: a.inSum + r.inSum, outSum: a.outSum + r.outSum }),
    { inSum: 0, outSum: 0 },
  )

  return (
    <section className="card">
      <h2>달별 손익</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>달</th>
              <th className="num">들어온 돈</th>
              <th className="num">나간 돈</th>
              <th className="num">남음</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.m}>
                <td>{r.m}</td>
                <td className="num">{won(r.inSum)}</td>
                <td className="num">{won(r.outSum)}</td>
                <td
                  className="num"
                  style={{ fontWeight: 600, color: r.bal < 0 ? 'var(--bad)' : undefined }}
                >
                  {won(r.bal)}
                </td>
              </tr>
            ))}
            <tr>
              <th>합계</th>
              <th className="num">{won(T.inSum)}</th>
              <th className="num">{won(T.outSum)}</th>
              <th
                className="num"
                style={{ color: T.inSum - T.outSum < 0 ? 'var(--bad)' : undefined }}
              >
                {won(T.inSum - T.outSum)}
              </th>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint" style={{ marginTop: 10 }}>
        통장 사이 이동은 수입도 지출도 아니라서 빼고 셌습니다.
      </p>
    </section>
  )
}

function WhTab() {
  const { rows: events } = useCollection<MbEvent>('events')
  const { byId: people } = useCollection<Person>('people')
  const [sp, setSp] = useSearchParams()

  /* 지급일이 있는 달들. 지급일이 없는 정산은 여기 안 뜬다 —
     그게 바로 신고에서 빠지는 건이라, 아래에 따로 적어 둔다. */
  const paidMonths = [
    ...new Set(
      events
        .filter((e) => e.status === 'paid' && e.paidOn)
        .map((e) => String(e.paidOn).slice(0, 7)),
    ),
  ]
    .sort()
    .reverse()

  const ym = sp.get('month') ?? (paidMonths[0] ?? thisMonth())

  function setMonth(v: string) {
    const next = new URLSearchParams(sp)
    next.set('month', v)
    setSp(next, { replace: true })
  }

  const rows = whRows(
    events,
    ym,
    (ev) => String(ev.paidOn ?? ''),
    (pid) => people.get(pid)?.name ?? '',
  )
  const ppl = whPeople(rows)
  const total = rows.reduce((a, r) => a + r.amount, 0)
  const sumInc = ppl.reduce((a, o) => a + o.inc, 0)
  const sumLoc = ppl.reduce((a, o) => a + o.loc, 0)

  /* 지급 완료인데 지급일이 없는 정산. 이게 있으면 신고에서 빠진다. */
  const noDate = events.filter((e) => e.status === 'paid' && !e.paidOn)

  return (
    <div className="stack">
      <section className="card">
        <div className="filterbar">
          <select value={ym} onChange={(e) => setMonth(e.target.value)}>
            {(paidMonths.includes(ym) ? paidMonths : [ym, ...paidMonths]).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <span style={{ color: 'var(--muted)', fontSize: 13 }}>
            신고 기한 <b style={{ color: 'var(--ink)' }}>{whDue(ym)}</b>
          </span>
        </div>
        <div style={{ marginTop: 10, fontSize: 13, color: 'var(--muted)' }}>
          지급 {won(total)} · 소득세 {won(sumInc)} · 지방소득세 {won(sumLoc)} · 합계{' '}
          <b style={{ color: 'var(--ink)' }}>{won(sumInc + sumLoc)}</b>
        </div>
        <div className="note n-info" style={{ marginTop: 10, fontSize: 12.5 }}>
          마블은 3.3%를 떼지 않고 전액 보냅니다. 그래서 이 세금은 받는
          사람에게서 뗀 돈이 아니라 <b>회사가 내야 할 돈</b>입니다.
        </div>
      </section>

      {noDate.length ? (
        <div className="note n-warn">
          <b>지급일이 없는 정산이 {noDate.length}건 있습니다.</b>
          <br />
          지급일이 없으면 어느 달 신고에 넣을지 알 수 없어서 이 표에 안
          올라옵니다 — 그대로 두면 신고에서 빠집니다.
          <ul style={{ margin: '8px 0 0 18px' }}>
            {noDate.map((e) => (
              <li key={e.id}>{e.name || '(이름 없음)'}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <section className="card">
        <h2>지급명세서 · 사람별</h2>
        {!ppl.length ? (
          <div className="empty">
            <strong>{ym}에 이체된 사례비가 없습니다</strong>
          </div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>이름</th>
                  <th className="num">건수</th>
                  <th className="num">지급액</th>
                  <th className="num">소득세</th>
                  <th className="num">지방소득세</th>
                  <th>행사</th>
                </tr>
              </thead>
              <tbody>
                {ppl.map((o) => (
                  <tr key={o.key}>
                    <td>
                      {o.name}
                      {!o.pid ? (
                        <div style={{ fontSize: 11.5, color: 'var(--warn)' }}>
                          명부에 없음
                        </div>
                      ) : null}
                    </td>
                    <td className="num">{o.n}</td>
                    <td className="num">{won(o.amount)}</td>
                    <td className="num">
                      {won(o.inc)}
                      {o.fixed ? (
                        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                          손으로 고침
                        </div>
                      ) : null}
                    </td>
                    <td className="num">{won(o.loc)}</td>
                    <td style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      {o.evList.join(', ')}
                    </td>
                  </tr>
                ))}
                <tr>
                  <th>합계</th>
                  <th className="num">{rows.length}</th>
                  <th className="num">{won(total)}</th>
                  <th className="num">{won(sumInc)}</th>
                  <th className="num">{won(sumLoc)}</th>
                  <th />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
