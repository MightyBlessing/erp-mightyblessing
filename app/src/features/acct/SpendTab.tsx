import { useSearchParams } from 'react-router-dom'
import { useCollection } from '../../hooks/useCollection'
import {
  filterLedger,
  sumLedger,
  ledgerMonths,
  bankBalance,
  type LedRowFull,
} from './ledger'
import { useLists } from '../conf/lists'
import { won, thisMonth } from '../format'
import type { Bank } from '../../types/db'

type BankFull = Bank & { open?: number; openOn?: string }

/** 「이번 달에 어디로 얼마나 나갔나」 한 장.
 *  장부는 줄을 보는 자리고, 여기는 덩어리를 보는 자리다. */
export function SpendTab() {
  const lists = useLists()
  const { rows: ledger } = useCollection<LedRowFull>('ledger')
  const { rows: banks } = useCollection<BankFull>('banks')

  const [sp, setSp] = useSearchParams()
  const months = ledgerMonths(ledger)
  const month = sp.get('month') ?? (months.includes(thisMonth()) ? thisMonth() : (months[0] ?? ''))

  function setMonth(v: string) {
    const next = new URLSearchParams(sp)
    if (v) next.set('month', v)
    else next.delete('month')
    setSp(next, { replace: true })
  }

  const rows = filterLedger(ledger, { month })
  const { inSum, outSum, moveN } = sumLedger(rows)

  /* 사업별 지출. 사업을 안 적은 줄은 「미분류」로 모은다 —
     숨기면 합계가 안 맞는다. */
  const byBiz = new Map<string, number>()
  for (const r of rows) {
    if (r.dir !== 'out') continue
    const k = r.biz || '미분류'
    byBiz.set(k, (byBiz.get(k) ?? 0) + Number(r.amt ?? 0))
  }
  const bizRows = [...byBiz.entries()].sort((a, b) => b[1] - a[1])
  const known = new Set(lists.biz)

  return (
    <div className="stack">
      <section className="card">
        <div className="filterbar">
          <select value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">전체 기간</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div style={{ marginTop: 10, fontSize: 13, color: 'var(--muted)' }}>
          들어온 돈 {won(inSum)} · 나간 돈 {won(outSum)} · 차액{' '}
          <b style={{ color: inSum - outSum < 0 ? 'var(--bad)' : 'var(--ink)' }}>
            {won(inSum - outSum)}
          </b>
          {moveN ? ` · 통장 이동 ${moveN}건은 빼고 셌습니다` : ''}
        </div>
      </section>

      <section className="card">
        <h2>통장 잔액</h2>
        {!banks.length ? (
          <div className="empty" style={{ padding: '20px 8px' }}>
            통장이 없습니다.
          </div>
        ) : (
          <table>
            <tbody>
              {banks.map((b) => (
                <tr key={b.id}>
                  <td>{b.name}</td>
                  <td className="num">{won(bankBalance(b, b.id, ledger))}</td>
                </tr>
              ))}
              <tr>
                <th>합계</th>
                <th className="num">
                  {won(
                    banks.reduce((a, b) => a + bankBalance(b, b.id, ledger), 0),
                  )}
                </th>
              </tr>
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>사업별 지출{month ? ` · ${month}` : ''}</h2>
        {!bizRows.length ? (
          <div className="empty" style={{ padding: '20px 8px' }}>
            이 기간에 나간 돈이 없습니다.
          </div>
        ) : (
          <table>
            <tbody>
              {bizRows.map(([k, v]) => (
                <tr key={k}>
                  <td>
                    {k}
                    {!known.has(k) && k !== '미분류' ? null : null}
                    {k === '미분류' ? (
                      <div style={{ fontSize: 12, color: 'var(--warn)' }}>
                        사업을 안 적은 줄입니다. 장부에서 채워주세요.
                      </div>
                    ) : null}
                  </td>
                  <td className="num">{won(v)}</td>
                  <td className="num" style={{ color: 'var(--muted)', width: 60 }}>
                    {outSum > 0 ? Math.round((v / outSum) * 100) : 0}%
                  </td>
                </tr>
              ))}
              <tr>
                <th>합계</th>
                <th className="num">{won(outSum)}</th>
                <th />
              </tr>
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
