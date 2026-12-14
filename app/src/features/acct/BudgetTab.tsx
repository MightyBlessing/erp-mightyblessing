import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCollection } from '../../hooks/useCollection'
import { put, remove, newId } from '../../services/docs'
import { spentOf, budgetTotals, budgetYears, type Budget } from './budget'
import { type LedRowFull } from './ledger'
import { useLists } from '../conf/lists'
import { won } from '../format'
import type { MbEvent } from '../../types/db'

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']

export function BudgetTab({ canEdit }: { canEdit: boolean }) {
  const lists = useLists()
  const { rows: all } = useCollection<Budget>('budgets')
  const { rows: ledger } = useCollection<LedRowFull>('ledger')
  const { rows: events } = useCollection<MbEvent>('events')

  const [sp, setSp] = useSearchParams()
  const years = budgetYears(all)
  const y = sp.get('y') ?? years[0] ?? String(new Date().getFullYear())

  const [draft, setDraft] = useState<Partial<Budget> | null>(null)
  const [err, setErr] = useState('')
  /* 지우기는 한 번 더 묻는다. 「고치기」 바로 옆이라 한 칸
     어긋나면 예산이 그대로 사라진다. */
  const [del, setDel] = useState('')

  const list = all.filter((b) => String(b.y ?? '') === y)
  const T = budgetTotals(list, ledger)
  const evName = (id?: string) =>
    events.find((e) => e.id === id)?.name ?? '(없는 행사)'

  function setYear(v: string) {
    const next = new URLSearchParams(sp)
    next.set('y', v)
    setSp(next, { replace: true })
  }

  async function save() {
    const d = draft
    if (!d) return
    const amt = Number(d.amt ?? 0)
    if (!(amt > 0)) {
      setErr('예산 금액을 넣어주세요')
      return
    }
    const isEv = Boolean(d.ev) || d.kind === 'ev'
    if (isEv && !d.ev) {
      setErr('행사를 골라주세요')
      return
    }
    if (!isEv && !d.biz) {
      setErr('사업을 골라주세요')
      return
    }
    setErr('')
    await put('budgets', d.id || newId('bg'), {
      y,
      amt,
      memo: (d.memo ?? '').trim(),
      m: isEv ? '' : (d.m ?? ''),
      biz: isEv ? '' : (d.biz ?? ''),
      ev: isEv ? d.ev : '',
      updatedAt: new Date().toISOString(),
    })
    setDraft(null)
  }

  const bizRows = list
    .filter((b) => !b.ev)
    .sort((a, b) => (a.biz + (a.m ?? '')).localeCompare(b.biz + (b.m ?? ''), 'ko'))
  const evRows = list.filter((b) => Boolean(b.ev))

  function Row({ b }: { b: Budget }) {
    const used = spentOf(b, ledger)
    const amt = Number(b.amt ?? 0)
    const rate = amt > 0 ? used / amt : 0
    const over = used > amt
    return (
      <tr>
        <td>
          {b.ev ? evName(b.ev) : b.biz}
          {!b.ev && b.m ? (
            <span style={{ color: 'var(--muted)' }}> · {Number(b.m)}월</span>
          ) : null}
          {b.memo ? (
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{b.memo}</div>
          ) : null}
        </td>
        <td className="num">{won(amt)}</td>
        <td className="num">{won(used)}</td>
        <td className="num" style={{ color: over ? 'var(--bad)' : undefined }}>
          {won(amt - used)}
        </td>
        <td className="num" style={{ color: over ? 'var(--bad)' : undefined }}>
          {Math.round(rate * 100)}%
        </td>
        {canEdit ? (
          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
            {del === b.id ? (
              <>
                <button
                  className="btn danger sm"
                  onClick={() => {
                    setDel('')
                    void remove('budgets', b.id)
                  }}
                >
                  지움
                </button>{' '}
                <button className="btn sm" onClick={() => setDel('')}>
                  그만
                </button>
              </>
            ) : (
              <>
                <button className="btn sm" onClick={() => setDraft(b)}>
                  고치기
                </button>{' '}
                <button className="btn sm" onClick={() => setDel(b.id)}>
                  지우기
                </button>
              </>
            )}
          </td>
        ) : null}
      </tr>
    )
  }

  const kindNow = draft?.kind ?? (draft?.ev ? 'ev' : 'biz')

  return (
    <div className="stack">
      {canEdit && draft ? (
        <section className="card">
          <h2>{draft.id ? '예산 고치기' : '예산 잡기'}</h2>
          <div className="row3">
            <div className="field">
              <label htmlFor="bgKind">무엇에</label>
              <select
                id="bgKind"
                value={kindNow}
                onChange={(e) =>
                  setDraft({ ...draft, kind: e.target.value as 'biz' | 'ev' })
                }
              >
                <option value="biz">사업</option>
                <option value="ev">행사</option>
              </select>
            </div>
            {kindNow === 'ev' ? (
              <div className="field" style={{ gridColumn: 'span 2' }}>
                <label htmlFor="bgEv">행사</label>
                <select
                  id="bgEv"
                  value={draft.ev ?? ''}
                  onChange={(e) => setDraft({ ...draft, ev: e.target.value })}
                >
                  <option value="">— 고르세요 —</option>
                  {events.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name || '(이름 없음)'}
                      {e.on ? ` · ${e.on}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="bgBiz">사업</label>
                  <select
                    id="bgBiz"
                    value={draft.biz ?? ''}
                    onChange={(e) => setDraft({ ...draft, biz: e.target.value })}
                  >
                    <option value="">— 고르세요 —</option>
                    {lists.biz.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="bgM">기간</label>
                  <select
                    id="bgM"
                    value={draft.m ?? ''}
                    onChange={(e) => setDraft({ ...draft, m: e.target.value })}
                  >
                    <option value="">{y}년 전체</option>
                    {MONTHS.map((m) => (
                      <option key={m} value={m}>
                        {Number(m)}월
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </div>
          <div className="row2">
            <div className="field">
              <label htmlFor="bgAmt">예산 금액</label>
              <input
                id="bgAmt"
                type="number"
                inputMode="numeric"
                value={draft.amt ?? ''}
                onChange={(e) => setDraft({ ...draft, amt: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label htmlFor="bgMemo">메모</label>
              <input
                id="bgMemo"
                value={draft.memo ?? ''}
                onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
                placeholder="예: 최종 승인 예산 · 1차안"
              />
            </div>
          </div>
          {err ? <div className="note n-bad">{err}</div> : null}
          <div className="actions" style={{ marginTop: 10 }}>
            <button className="btn primary" onClick={() => void save()}>
              저장
            </button>
            <button className="btn" onClick={() => setDraft(null)}>
              취소
            </button>
          </div>
          <p className="hint" style={{ marginTop: 10 }}>
            집행액은 <b>장부에서 자동으로</b> 셉니다. 둘 다 손으로 적으면
            금방 어긋납니다.
          </p>
        </section>
      ) : null}

      <section className="card">
        <div className="filterbar">
          <select value={y} onChange={(e) => setYear(e.target.value)}>
            {years.map((v) => (
              <option key={v} value={v}>
                {v}년
              </option>
            ))}
          </select>
          <span style={{ flex: 1 }} />
          {canEdit ? (
            <button className="btn primary" onClick={() => setDraft({ kind: 'biz' })}>
              예산 잡기
            </button>
          ) : null}
        </div>
        <div style={{ marginTop: 10, fontSize: 13, color: 'var(--muted)' }}>
          예산 {won(T.plan)} · 집행 {won(T.used)} · 남음{' '}
          <b style={{ color: T.left < 0 ? 'var(--bad)' : 'var(--ink)' }}>
            {won(T.left)}
          </b>{' '}
          · 소진 {Math.round(T.rate * 100)}%
        </div>
      </section>

      {!list.length ? (
        <section className="card">
          <div className="empty">
            <strong>{y}년 예산이 없습니다</strong>
            사업이나 행사마다 예산을 잡으면 집행액이 장부에서 자동으로
            따라붙습니다.
          </div>
        </section>
      ) : (
        <>
          {bizRows.length ? (
            <section className="card">
              <h2>사업 예산</h2>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>사업</th>
                      <th className="num">예산</th>
                      <th className="num">집행</th>
                      <th className="num">남음</th>
                      <th className="num">소진</th>
                      {canEdit ? <th /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {bizRows.map((b) => (
                      <Row key={b.id} b={b} />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {evRows.length ? (
            <section className="card">
              <h2>행사 예산</h2>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>행사</th>
                      <th className="num">예산</th>
                      <th className="num">집행</th>
                      <th className="num">남음</th>
                      <th className="num">소진</th>
                      {canEdit ? <th /> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {evRows.map((b) => (
                      <Row key={b.id} b={b} />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}
