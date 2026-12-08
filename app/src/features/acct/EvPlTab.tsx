import { useSearchParams } from 'react-router-dom'
import { Link } from 'react-router-dom'
import { useCollection } from '../../hooks/useCollection'
import { evPlRows, type Rcv } from './evpl'
import { won } from '../format'
import { paths } from '../../routes/paths'
import type { LedRowFull } from './ledger'
import type { Bank, MbEvent } from '../../types/db'

export function EvPlTab() {
  const { rows: events } = useCollection<MbEvent & { mode?: string; rev?: number; rcvs?: Rcv[] }>('events')
  const { rows: ledger } = useCollection<LedRowFull>('ledger')
  const { rows: banks } = useCollection<Bank>('banks')

  /* 어느 행사를 펼쳐 봤는지도 주소에 둔다. 그래야 그 화면을 보낼 수 있다. */
  const [sp, setSp] = useSearchParams()
  const sel = sp.get('ev') ?? ''

  const bankName = (id?: string) => banks.find((b) => b.id === id)?.name ?? '—'

  const L = evPlRows(events, ledger)
  const T = L.reduce(
    (a, g) => ({
      inn: a.inn + g.inn,
      fee: a.fee + g.fee,
      other: a.other + g.other,
      bal: a.bal + g.bal,
      due: a.due + Math.max(0, g.due),
    }),
    { inn: 0, fee: 0, other: 0, bal: 0, due: 0 },
  )

  const cur = L.find((g) => g.ev.id === sel)

  function pick(id: string) {
    const next = new URLSearchParams(sp)
    if (id && id !== sel) next.set('ev', id)
    else next.delete('ev')
    setSp(next, { replace: true })
  }

  return (
    <div className="stack">
      <section className="card">
        <h2>행사별 수지</h2>
        {!L.length ? (
          <div className="empty">
            <strong>아직 볼 게 없습니다</strong>
            장부 거래에 행사를 매달면 여기서 행사마다 남았는지 밑졌는지
            나옵니다.
          </div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>행사</th>
                  <th className="num">들어온 돈</th>
                  <th className="num">사례비</th>
                  <th className="num">그 밖</th>
                  <th className="num">남음</th>
                </tr>
              </thead>
              <tbody>
                {L.map((g) => (
                  <tr
                    key={g.ev.id}
                    style={sel === g.ev.id ? { background: 'var(--accent-soft)' } : undefined}
                  >
                    <td>
                      <button className="linkbtn" onClick={() => pick(g.ev.id)}>
                        <b>{g.ev.name || '(이름 없음)'}</b>
                      </button>
                      {g.ev.on ? (
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>{g.ev.on}</div>
                      ) : null}
                    </td>
                    <td className="num">
                      {won(g.inn)}
                      {g.due > 0 ? (
                        <div style={{ fontSize: 11.5, color: 'var(--warn)' }}>
                          미수 {won(g.due)}
                        </div>
                      ) : null}
                    </td>
                    <td className="num">{won(g.fee)}</td>
                    <td className="num">{won(g.other)}</td>
                    <td
                      className="num"
                      style={{ fontWeight: 600, color: g.bal < 0 ? 'var(--bad)' : undefined }}
                    >
                      {won(g.bal)}
                    </td>
                  </tr>
                ))}
                <tr>
                  <th>합계</th>
                  <th className="num">
                    {won(T.inn)}
                    {T.due > 0 ? (
                      <div style={{ fontSize: 11.5, color: 'var(--warn)' }}>
                        미수 {won(T.due)}
                      </div>
                    ) : null}
                  </th>
                  <th className="num">{won(T.fee)}</th>
                  <th className="num">{won(T.other)}</th>
                  <th className="num" style={{ color: T.bal < 0 ? 'var(--bad)' : undefined }}>
                    {won(T.bal)}
                  </th>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {cur ? (
        <section className="card">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1 }}>{cur.ev.name || '행사'} — 오간 돈</span>
            <Link className="btn sm" to={paths.settle(cur.ev.id)}>
              정산표
            </Link>
            <button className="btn sm" onClick={() => pick('')}>
              닫기
            </button>
          </h2>

          {cur.rows.length ? (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>날짜</th>
                    <th>내역</th>
                    <th>통장</th>
                    <th className="num">금액</th>
                  </tr>
                </thead>
                <tbody>
                  {cur.rows.map((r) => {
                    const isIn = r.dir === 'in'
                    return (
                      <tr key={r.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{r.on}</td>
                        <td>
                          {r.memo || r.item || ''}
                          {r.item ? (
                            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{r.item}</div>
                          ) : null}
                        </td>
                        <td style={{ color: 'var(--muted)', fontSize: 12.5 }}>
                          {bankName(r.bank)}
                        </td>
                        <td
                          className="num"
                          style={{
                            whiteSpace: 'nowrap',
                            color: isIn ? 'var(--accent-ink)' : 'var(--bad)',
                          }}
                        >
                          {isIn ? '+' : '−'}
                          {won(r.amt)}
                        </td>
                      </tr>
                    )
                  })}
                  <tr>
                    <th>남음</th>
                    <th />
                    <th />
                    <th className="num">{won(cur.bal)}</th>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty" style={{ padding: '20px 8px' }}>
              장부에 이 행사로 매단 줄이 없습니다.
            </div>
          )}

          {cur.due > 0 ? (
            <div className="note n-warn" style={{ margin: '12px 0 0' }}>
              <b>미수금 {won(cur.due)}</b> — 받기로 한 {won(cur.plan)} 중{' '}
              {won(cur.got)}만 들어왔습니다.
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}
