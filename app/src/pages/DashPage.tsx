import { Link } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useCollection } from '../hooks/useCollection'
import { useRoles, useMembers, usePeople } from '../hooks/useOrg'
import { paths } from '../routes/paths'
import { docList, type Doc } from '../features/docs/doc'
import { progress, type ApprovalRec } from '../features/settle/progress'
import { compute } from '../features/settle/compute'
import { ledIdBySrc } from '../features/settle/actions'
import { bankBalance, type LedRowFull } from '../features/acct/ledger'
import { advOpen, advSum, type Adv } from '../features/acct/adv'
import { won } from '../features/format'
import type { Bank, MbEvent, Member, Person } from '../types/db'

/** 정산표에 이름이 있고 계정이 연결된 사람들 */
function confirmUidsOf(
  ev: MbEvent,
  people: Record<string, Person & { uid?: string }>,
  members: Record<string, Member>,
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const m of ev.members ?? []) {
    const u = m.pid ? people[m.pid]?.uid : undefined
    if (u && members[u] && !seen.has(u)) {
      seen.add(u)
      out.push(u)
    }
  }
  return out
}

export function DashPage() {
  const { session, me } = useAuth()
  const uid = session?.user.id ?? ''
  const roles = useRoles()
  const members = useMembers()
  const people = usePeople()

  const { rows: docs } = useCollection<Doc>('docs')
  const { rows: events } = useCollection<MbEvent>('events')
  const { rows: approvals } = useCollection<ApprovalRec & { id: string }>('approvals')
  const { rows: ledger, byId: ledgerById } = useCollection<LedRowFull>('ledger')
  const { rows: banks } = useCollection<Bank & { open?: number; openOn?: string }>('banks')
  const { rows: adv } = useCollection<Adv>('adv')

  const todo = docList(docs, 'todo', uid)

  /* 내 손에 있는 정산 */
  const mySettles = events.filter((ev) => {
    if (ev.status === 'paid' || ev.status === 'draft') return false
    const mine = approvals.filter((a) => a.eventId === ev.id)
    const p = progress(ev, {
      roles,
      approvals: mine,
      confirmUids: confirmUidsOf(ev, people, members),
    })
    const role = roles[uid]
    if (role === 'accounting' && !p.accDone && !p.okAcc.includes(uid)) return true
    if (p.missConf.includes(uid)) return true
    if (role === 'ceo' && p.accDone && p.confirmDone && !p.ceoDone) return true
    if (role === 'accounting' && p.status === 'approved') return true
    return false
  })

  /* 돈은 나갔는데 장부에 줄이 없는 정산 */
  const missingLedger = events.filter(
    (ev) => ev.status === 'paid' && !ledIdBySrc(ledgerById, `ev:${ev.id}`),
  )

  const openAdv = advOpen(adv)
  const totalBal = banks.reduce((a, b) => a + bankBalance(b, b.id, ledger), 0)

  return (
    <div className="stack">
      <section className="card">
        <h2>{me?.name || me?.email || ''} 님, 안녕하세요</h2>
        <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 4 }}>
          오늘 볼 것만 모아 두었습니다.
        </div>
      </section>

      <div className="row2">
        <section className="card">
          <h2>결재할 문서</h2>
          {!todo.length ? (
            <div className="empty" style={{ padding: '20px 8px' }}>
              차례가 온 문서가 없습니다.
            </div>
          ) : (
            <ul className="log">
              {todo.slice(0, 6).map((d) => (
                <li key={d.id}>
                  <Link to={paths.doc(d.id)}>{d.title || '(제목 없음)'}</Link>
                </li>
              ))}
            </ul>
          )}
          <div className="actions" style={{ marginTop: 10 }}>
            <Link className="btn sm" to={paths.docs('todo')}>
              전부 보기 ({todo.length})
            </Link>
          </div>
        </section>

        <section className="card">
          <h2>내 차례인 정산</h2>
          {!mySettles.length ? (
            <div className="empty" style={{ padding: '20px 8px' }}>
              차례가 온 정산이 없습니다.
            </div>
          ) : (
            <ul className="log">
              {mySettles.slice(0, 6).map((ev) => (
                <li key={ev.id}>
                  <Link to={paths.settle(ev.id)}>{ev.name || '(이름 없음)'}</Link> ·{' '}
                  {won(compute(ev).payTotal)}
                </li>
              ))}
            </ul>
          )}
          <div className="actions" style={{ marginTop: 10 }}>
            <Link className="btn sm" to={paths.settles()}>
              행사 전부 보기
            </Link>
          </div>
        </section>
      </div>

      {missingLedger.length ? (
        <div className="note n-warn">
          <b>회계장부에 안 들어간 지급이 {missingLedger.length}건 있습니다.</b>
          <br />
          돈은 나갔는데 장부에 줄이 없습니다. 통장 잔액과 장부가 그만큼
          어긋나 있습니다.
          <ul style={{ margin: '8px 0 0 18px' }}>
            {missingLedger.map((ev) => (
              <li key={ev.id}>
                <Link to={paths.settle(ev.id)}>{ev.name || '(이름 없음)'}</Link> ·{' '}
                {won(compute(ev).payTotal)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="row2">
        <section className="card">
          <h2>통장 잔액</h2>
          {!banks.length ? (
            <div className="empty" style={{ padding: '20px 8px' }}>
              통장이 없습니다.{' '}
              <Link to={paths.acct('banks')}>만들러 가기</Link>
            </div>
          ) : (
            <>
              <table>
                <tbody>
                  {banks.map((b) => (
                    <tr key={b.id}>
                      <td>{b.name}</td>
                      <td className="num">{won(bankBalance(b, b.id, ledger))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ marginTop: 8, fontWeight: 600 }}>
                합계 {won(totalBal)}
              </div>
            </>
          )}
        </section>

        <section className="card">
          <h2>대신결제</h2>
          {!openAdv.length ? (
            <div className="empty" style={{ padding: '20px 8px' }}>
              못 받은 돈이 없습니다.
            </div>
          ) : (
            <>
              <div style={{ fontSize: 15, fontWeight: 600 }}>
                {won(advSum(openAdv))}
              </div>
              <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 4 }}>
                {openAdv.length}건이 아직 안 갚아졌습니다.
              </div>
            </>
          )}
          <div className="actions" style={{ marginTop: 10 }}>
            <Link className="btn sm" to={paths.acct('adv')}>
              보러 가기
            </Link>
          </div>
        </section>
      </div>
    </div>
  )
}
