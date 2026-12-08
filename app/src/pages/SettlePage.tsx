import { Link, useParams } from 'react-router-dom'
import { useDoc } from '../hooks/useCollection'
import { paths } from '../routes/paths'
import { compute } from '../features/settle/compute'
import { won } from '../features/format'
import type { MbEvent } from '../types/db'

const STATUS_LABEL: Record<string, string> = {
  draft: '작성중',
  submitted: '결재중',
  acct: '회계 승인 대기',
  team: '팀원 확인 대기',
  ceo: '대표 결재 대기',
  paid: '지급완료',
  rejected: '반려',
}

export function SettlePage() {
  const { id } = useParams<{ id: string }>()
  const ev = useDoc<MbEvent>('events', id)

  if (!ev) {
    return (
      <div className="card">
        <div className="empty">
          <strong>없는 행사입니다</strong>
          지워졌거나 주소가 잘못됐을 수 있습니다.
          <div style={{ marginTop: 12 }}>
            <Link className="btn" to={paths.settles()}>
              행사 목록으로
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const c = compute(ev)
  const ms = ev.members ?? []

  return (
    <div className="evcols">
      <div className="stack" style={{ minWidth: 0 }}>
        <section className="card">
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>행사 정산</div>
          <div style={{ fontSize: 21, fontWeight: 700, margin: '2px 0 10px' }}>
            {ev.name || '(이름 없음)'}
          </div>
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>
            {ev.on || '날짜 없음'}
            {ev.place ? ` · ${ev.place}` : ''} · {STATUS_LABEL[ev.status] ?? ev.status}
          </div>
        </section>

        <section className="card">
          <h2>정산표</h2>
          <table>
            <thead>
              <tr>
                <th>이름</th>
                <th>일수</th>
                <th style={{ textAlign: 'right' }}>책정</th>
                <th style={{ textAlign: 'right' }}>지급액</th>
              </tr>
            </thead>
            <tbody>
              {ms.map((m, i) => (
                <tr key={i}>
                  <td>{m.name || '—'}</td>
                  <td>{c.days[i]}일</td>
                  <td style={{ textAlign: 'right' }}>
                    {c.fixed[i] === null ? '—' : won(c.fixed[i]!)}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {won(c.days[i] * c.rate + c.alloc[i])}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {c.scaled ? (
            <div className="note n-warn" style={{ marginTop: 12 }}>
              <b>책정한 합이 예산을 넘어서 다 같이 줄였습니다.</b>
              <br />
              누구 하나를 깎은 게 아니라 전부 같은 비율로 줄었습니다.
            </div>
          ) : null}
        </section>

        <section className="card">
          <h2>계산</h2>
          <table>
            <tbody>
              <tr>
                <td>순익</td>
                <td style={{ textAlign: 'right' }}>{won(c.net)}</td>
              </tr>
              <tr>
                <td>사례비 예산 ({Math.round(c.ratio * 100)}%)</td>
                <td style={{ textAlign: 'right' }}>{won(c.fundBase)}</td>
              </tr>
              <tr>
                <td>지급 가능액 (예산 ÷ 1.033)</td>
                <td style={{ textAlign: 'right' }}>{won(c.payBudget)}</td>
              </tr>
              <tr>
                <td>당일 일급 ({c.workedCount}일)</td>
                <td style={{ textAlign: 'right' }}>{won(c.dayTotal)}</td>
              </tr>
              <tr>
                <td>준비 사례비</td>
                <td style={{ textAlign: 'right' }}>{won(c.prepTotal)}</td>
              </tr>
              <tr>
                <td>
                  <b>실지급 합계</b>
                </td>
                <td style={{ textAlign: 'right' }}>
                  <b>{won(c.payTotal)}</b>
                </td>
              </tr>
              <tr>
                <td>원천세 (회사 부담)</td>
                <td style={{ textAlign: 'right' }}>{won(c.whTotal)}</td>
              </tr>
              <tr>
                <td>남는 예산</td>
                <td style={{ textAlign: 'right' }}>{won(c.leftover)}</td>
              </tr>
            </tbody>
          </table>
          <div className="note n-info" style={{ marginTop: 12, fontSize: 12.5 }}>
            마블은 원천세 3.3%를 떼지 않고 전액 보내고, 회사가 다음 달에 따로
            신고합니다. 그래서 예산을 103.3%로 잡습니다.
          </div>
        </section>
      </div>

      <aside className="stack evside">
        <section className="card">
          <h2>결재</h2>
          <div className="note n-info" style={{ fontSize: 12.5 }}>
            결재·지급 단추는 아직 안 넘어왔습니다. 그동안은 기존 ERP에서
            눌러주세요. 자료는 같은 곳을 봅니다.
          </div>
          <a
            className="btn"
            style={{ marginTop: 10 }}
            href={`https://erp-mightyblessing.vercel.app/#settle/${ev.id}`}
          >
            기존 ERP에서 열기
          </a>
        </section>
      </aside>
    </div>
  )
}
