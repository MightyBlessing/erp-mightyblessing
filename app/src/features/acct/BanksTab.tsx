import { useState } from 'react'
import { useCollection } from '../../hooks/useCollection'
import { put, remove, newId } from '../../services/docs'
import { bankBalance, type LedRowFull } from './ledger'
import { won } from '../format'
import type { Bank } from '../../types/db'

type BankFull = Bank & { open?: number; openOn?: string; no?: string; ord?: number }

export function BanksTab({ canEdit }: { canEdit: boolean }) {
  const { rows: banks, loading } = useCollection<BankFull>('banks')
  const { rows: ledger } = useCollection<LedRowFull>('ledger')
  const [edit, setEdit] = useState<BankFull | null>(null)
  const [err, setErr] = useState('')

  const sorted = [...banks].sort(
    (a, b) => (a.ord ?? 0) - (b.ord ?? 0) || (a.name ?? '').localeCompare(b.name ?? ''),
  )

  async function save(b: BankFull) {
    if (!b.name?.trim()) {
      setErr('통장 이름을 넣어주세요')
      return
    }
    setErr('')
    const { id, ...body } = b
    await put('banks', id || newId('b'), {
      ...body,
      name: b.name.trim(),
      updatedAt: new Date().toISOString(),
    })
    setEdit(null)
  }

  if (loading) return <div className="card"><div className="empty">불러오는 중…</div></div>

  return (
    <div className="stack">
      {canEdit ? (
        <section className="card">
          <h2>{edit?.id ? '통장 고치기' : '통장 만들기'}</h2>
          <div className="row2">
            <div className="field">
              <label htmlFor="bkName">이름</label>
              <input
                id="bkName"
                value={edit?.name ?? ''}
                onChange={(e) => setEdit({ ...(edit ?? { id: '', name: '' }), name: e.target.value })}
                placeholder="주거래, 운영비 …"
              />
            </div>
            <div className="field">
              <label htmlFor="bkNo">계좌번호</label>
              <input
                id="bkNo"
                value={edit?.no ?? ''}
                onChange={(e) => setEdit({ ...(edit ?? { id: '', name: '' }), no: e.target.value })}
              />
            </div>
          </div>
          <div className="row2">
            <div className="field">
              <label htmlFor="bkOpen">이월금액</label>
              <input
                id="bkOpen"
                type="number"
                value={edit?.open ?? ''}
                onChange={(e) =>
                  setEdit({ ...(edit ?? { id: '', name: '' }), open: Number(e.target.value) })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="bkOpenOn">이월 시점</label>
              <input
                id="bkOpenOn"
                type="date"
                value={edit?.openOn ?? ''}
                onChange={(e) =>
                  setEdit({ ...(edit ?? { id: '', name: '' }), openOn: e.target.value })
                }
              />
              <p className="hint" style={{ margin: '6px 0 0' }}>
                이 날짜 이전 거래는 잔액에 안 셉니다. 이월금액에 이미 들어
                있으니까요.
              </p>
            </div>
          </div>
          {err ? <div className="note n-bad">{err}</div> : null}
          <div className="actions" style={{ marginTop: 10 }}>
            <button
              className="btn primary"
              onClick={() => void save(edit ?? { id: '', name: '' })}
            >
              저장
            </button>
            {edit?.id ? (
              <button className="btn" onClick={() => setEdit(null)}>
                그만두기
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="card">
        <h2>통장</h2>
        {!sorted.length ? (
          <div className="empty">
            <strong>통장이 없습니다</strong>
            거래는 어느 통장에서 오갔는지가 있어야 잔액이 맞습니다.
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>이름</th>
                <th>계좌번호</th>
                <th style={{ textAlign: 'right' }}>잔액</th>
                {canEdit ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {sorted.map((b) => (
                <tr key={b.id}>
                  <td>{b.name}</td>
                  <td style={{ color: 'var(--muted)' }}>{b.no || '—'}</td>
                  <td style={{ textAlign: 'right' }}>
                    {won(bankBalance(b, b.id, ledger))}
                  </td>
                  {canEdit ? (
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button className="btn sm" onClick={() => setEdit(b)}>
                        고치기
                      </button>{' '}
                      <button
                        className="btn sm"
                        onClick={() => {
                          /* 거래가 매달려 있는 통장을 지우면 그 줄들의
                             잔액이 갈 곳을 잃는다. 먼저 세어 보고 막는다. */
                          const used = ledger.filter(
                            (r) => r.bank === b.id || r.to === b.id,
                          ).length
                          if (used) {
                            setErr(
                              `이 통장에 거래가 ${used}건 매달려 있어서 지울 수 없습니다. 거래를 먼저 옮기거나 지워주세요.`,
                            )
                            return
                          }
                          void remove('banks', b.id)
                        }}
                      >
                        지우기
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
