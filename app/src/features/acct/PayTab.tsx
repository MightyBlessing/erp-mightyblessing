/* ─── 지급 대기 · 지급 완료 ───
   승인이 끝난 지출결의서가 모이는 자리다. 「아직 안 나간 돈이
   얼마인가」를 아침에 한 번 보는 화면이라, 숫자 다섯 장을 먼저
   깔고 목록은 그 아래에 둔다 — erp.html 과 같은 차례.

   여기서 지급 처리를 하지는 않는다. 그건 문서 한 장을 열고,
   금액과 받는 사람을 눈으로 확인한 뒤에 하는 일이다. */

import { Link, useSearchParams } from 'react-router-dom'
import { useCollection } from '../../hooks/useCollection'
import { paths } from '../../routes/paths'
import { docStatus, type Doc } from '../docs/doc'
import { expTotal } from '../docs/preview'
import {
  acctList,
  evFiles,
  expenses,
  groupKey,
  paidOn,
  payLate,
  payState,
  schedOn,
  sumDocs,
  GROUP_LABEL,
  PAY_LABEL,
  type GroupBy,
  type PayTab as Tab,
} from './pay'
import { won, thisMonth } from '../format'
import type { MbEvent } from '../../types/db'

function Tile({ k, v, s, hot }: { k: string; v: string; s?: string; hot?: boolean }) {
  return (
    <div className={hot ? 'tile hot' : 'tile'}>
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      {s ? <div className="s">{s}</div> : null}
    </div>
  )
}

const TABS: [Tab, string][] = [
  ['pending', '지급 대기'],
  ['paid', '지급 완료'],
  ['all', '전체'],
]

export function PayTab() {
  const { rows: docs } = useCollection<Doc>('docs')
  const { rows: events } = useCollection<MbEvent>('events')
  const [sp, setSp] = useSearchParams()

  const tab = (sp.get('pay') ?? 'pending') as Tab
  const by = (sp.get('by') ?? 'event') as GroupBy

  function setParam(k: string, v: string) {
    const next = new URLSearchParams(sp)
    next.set(k, v)
    setSp(next, { replace: true })
  }

  const evName = (id: string) => events.find((e) => e.id === id)?.name ?? ''

  const all = expenses(docs)
  const approved = all.filter((d) => docStatus(d) === 'approved')
  const pending = approved.filter((d) => payState(d) !== 'paid')
  const paid = approved.filter((d) => payState(d) === 'paid')
  const inflight = all.filter((d) => {
    const s = docStatus(d)
    return s === 'submitted' || s === 'progress'
  })
  const mPaid = paid.filter((d) => paidOn(d).slice(0, 7) === thisMonth())
  const noEv = paid.filter((d) => !evFiles(d).length)
  const late = pending.filter((d) => payLate(d))

  /* 분류별 집계는 지급 완료된 것만 센다. 승인만 되고 아직 안 나간
     돈까지 섞으면 「이번 달에 얼마 썼나」가 틀린다. */
  const g = new Map<string, { n: number; v: number }>()
  for (const d of paid) {
    const k = groupKey(d, by, evName)
    const cur = g.get(k) ?? { n: 0, v: 0 }
    cur.n += 1
    cur.v += expTotal(d)
    g.set(k, cur)
  }
  const order = [...g.entries()].sort((a, b) => b[1].v - a[1].v)
  const gmax = order.reduce((a, [, x]) => Math.max(a, x.v), 0) || 1
  const gtotal = order.reduce((a, [, x]) => a + x.v, 0)

  const list = acctList(docs, tab)

  return (
    <div className="stack">
      <div className="tiles">
        <Tile
          k="지급 대기"
          v={won(sumDocs(pending))}
          s={`${pending.length}건 · 승인됨`}
          hot={pending.length > 0}
        />
        <Tile k="이번 달 지급" v={won(sumDocs(mPaid))} s={`${mPaid.length}건`} />
        <Tile k="지급 완료 누계" v={won(sumDocs(paid))} s={`${paid.length}건`} />
        <Tile k="결재 중 지출" v={won(sumDocs(inflight))} s={`${inflight.length}건`} />
        <Tile
          k="증빙 없는 지급"
          v={`${noEv.length}건`}
          s={noEv.length ? '영수증을 붙여주세요' : '모두 갖춰졌습니다'}
          hot={noEv.length > 0}
        />
      </div>

      {late.length ? (
        <div className="note n-bad">
          <b>예정일이 지난 지급이 {late.length}건 있습니다.</b>
          <br />
          송금하셨으면 그 문서에서 이체일을 적어주세요. 안 적으면 원천세
          신고가 한 달 밀립니다.
        </div>
      ) : null}

      <section className="card">
        <h2>{GROUP_LABEL[by]}별 지출</h2>
        <div className="tabs" style={{ margin: '0 0 12px' }}>
          {(Object.keys(GROUP_LABEL) as GroupBy[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={by === k ? 'true' : 'false'}
              onClick={() => setParam('by', k)}
            >
              {GROUP_LABEL[k]}
            </button>
          ))}
        </div>
        {!order.length ? (
          <div className="empty" style={{ padding: '24px 8px' }}>
            지급 완료된 지출이 아직 없습니다.
          </div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>{GROUP_LABEL[by]}</th>
                  <th className="num">건수</th>
                  <th className="num">금액</th>
                  <th style={{ width: '34%' }}>비중</th>
                </tr>
              </thead>
              <tbody>
                {order.map(([k, x]) => (
                  <tr key={k}>
                    <td>
                      <b>{k}</b>
                    </td>
                    <td className="num">{x.n}</td>
                    <td className="num" style={{ fontFamily: 'var(--font-num)' }}>
                      {won(x.v)}
                    </td>
                    <td>
                      <div style={{ height: 9, borderRadius: 5, background: 'var(--line)' }}>
                        <div
                          style={{
                            height: 9,
                            width: `${Math.max(2, Math.round((x.v / gmax) * 100))}%`,
                            borderRadius: 5,
                            background: 'var(--accent)',
                          }}
                        />
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {Math.round((x.v / (gtotal || 1)) * 100)}%
                      </span>
                    </td>
                  </tr>
                ))}
                <tr>
                  <th>합계</th>
                  <th className="num">{paid.length}</th>
                  <th className="num" style={{ fontFamily: 'var(--font-num)' }}>
                    {won(gtotal)}
                  </th>
                  <th />
                </tr>
              </tbody>
            </table>
          </div>
        )}
        <p className="hint" style={{ marginTop: 10 }}>
          지급 완료된 건만 집계합니다. 승인만 되고 아직 안 나간 돈은 위
          ‘지급 대기’에 있습니다.
        </p>
      </section>

      <section className="card">
        <h2>지출 목록</h2>
        <div className="tabs" style={{ margin: '0 0 12px' }}>
          {TABS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={tab === k ? 'true' : 'false'}
              onClick={() => setParam('pay', k)}
            >
              {label}
              <span className="n">{acctList(docs, k).length}</span>
            </button>
          ))}
        </div>
        {!list.length ? (
          <div className="empty">
            <strong>해당하는 지출이 없습니다</strong>
            전자결재에서 지출결의서를 올리면 여기에 모입니다.
          </div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>제목</th>
                  <th>행사</th>
                  <th>계정과목</th>
                  <th>받는 사람</th>
                  <th className="num">금액</th>
                  <th>증빙</th>
                  <th>지급</th>
                  <th className="num">일자</th>
                </tr>
              </thead>
              <tbody>
                {list.map((d) => {
                  const ps = payState(d)
                  return (
                    <tr key={d.id}>
                      <td>
                        <Link to={paths.doc(d.id)}>
                          <b>{d.title || '(제목 없음)'}</b>
                        </Link>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>{d.no || ''}</div>
                      </td>
                      <td>{evName(String(d.eventId ?? '')) || '—'}</td>
                      <td style={{ color: 'var(--muted)' }}>{String(d.account ?? '') || '—'}</td>
                      <td>{String(d.payee ?? '') || '—'}</td>
                      <td className="num" style={{ fontFamily: 'var(--font-num)' }}>
                        {won(expTotal(d))}
                      </td>
                      <td>
                        {evFiles(d).length ? (
                          <span className="pill p-approved">{evFiles(d).length}</span>
                        ) : (
                          <span className="pill p-rejected">없음</span>
                        )}
                      </td>
                      <td>
                        <span
                          className={
                            'pill p-' +
                            (ps === 'paid' ? 'approved' : payLate(d) ? 'rejected' : 'pending')
                          }
                        >
                          {PAY_LABEL[ps]}
                        </span>
                        {ps === 'sched' ? (
                          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                            {schedOn(d)}
                            {payLate(d) ? ' 지남' : ''}
                          </div>
                        ) : null}
                      </td>
                      <td className="num" style={{ color: 'var(--muted)' }}>
                        {ps === 'paid'
                          ? paidOn(d)
                          : String(d.dueDate ?? '') || String(d.date ?? '')}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
