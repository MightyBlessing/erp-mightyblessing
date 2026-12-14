import { Fragment, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCollection } from '../../hooks/useCollection'
import { put, remove, newId } from '../../services/docs'
import {
  filterLedger,
  sumLedger,
  ledgerMonths,
  bankBalance,
  groupOf,
  LED_SORTS,
  LED_SORT_LABEL,
  type LedRowFull,
  type LedSort,
  type Dir,
} from './ledger'
import { won, today } from '../format'
import { useLists } from '../conf/lists'
import { itemNames } from '../report/detail'
import type { Bank, MbEvent } from '../../types/db'

type BankFull = Bank & { open?: number; openOn?: string }

const DIR_LABEL: Record<Dir, string> = {
  out: '출금',
  in: '입금',
  move: '통장 이동',
}

export function BookTab({ canEdit }: { canEdit: boolean }) {
  const lists = useLists()
  const { rows: ledger, byId } = useCollection<LedRowFull>('ledger')
  const { rows: banks } = useCollection<BankFull>('banks')
  const { rows: events } = useCollection<MbEvent>('events')

  /* 걸러낸 조건을 주소에 둔다. 「11월 주거래 통장만」을 그대로
     복사해서 보낼 수 있어야 한다. */
  const [sp, setSp] = useSearchParams()
  const month = sp.get('month') ?? ''
  const bank = sp.get('bank') ?? ''
  const biz = sp.get('biz') ?? ''
  const sort = (LED_SORTS as string[]).includes(sp.get('sort') ?? '')
    ? (sp.get('sort') as LedSort)
    : 'new'

  const [draft, setDraft] = useState<Partial<LedRowFull> | null>(null)
  const [err, setErr] = useState('')
  const [del, setDel] = useState('')

  function setParam(k: string, v: string) {
    const next = new URLSearchParams(sp)
    if (v) next.set(k, v)
    else next.delete(k)
    setSp(next, { replace: true })
  }

  const sortedBanks = [...banks].sort((a, b) =>
    (a.name ?? '').localeCompare(b.name ?? ''),
  )
  const bankName = (id?: string) =>
    sortedBanks.find((b) => b.id === id)?.name ?? '—'

  if (!sortedBanks.length) {
    return (
      <section className="card">
        <h2>장부</h2>
        <div className="empty" style={{ padding: '28px 8px' }}>
          <strong>통장부터 만들어야 합니다</strong>
          거래는 어느 통장에서 오갔는지가 있어야 잔액이 맞습니다.
        </div>
      </section>
    )
  }

  const rows = filterLedger(ledger, { month, bank, biz, sort })
  const { inSum, outSum, moveN } = sumLedger(rows)
  const months = ledgerMonths(ledger)

  /* 머리글마다 그 묶음의 건수와 금액. 끊어만 주고 숫자가 없으면
     「이 사업에 얼마 썼지」를 또 다른 화면에서 세야 한다. */
  const cols = 6 + (canEdit ? 1 : 0)
  const gsum = new Map<string, { n: number; i: number; o: number }>()
  for (const r of rows) {
    const g = groupOf(r, sort)
    if (!g) continue
    const v = gsum.get(g) ?? { n: 0, i: 0, o: 0 }
    v.n++
    if (r.dir === 'in') v.i += Number(r.amt) || 0
    else if (r.dir === 'out') v.o += Number(r.amt) || 0
    gsum.set(g, v)
  }

  async function save() {
    const d = draft
    if (!d) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.on ?? ''))) {
      setErr('날짜를 넣어주세요')
      return
    }
    if (!(Number(d.amt) > 0)) {
      setErr('금액을 넣어주세요')
      return
    }
    if (!d.bank) {
      setErr(d.dir === 'move' ? '보낸 통장을 골라주세요' : '통장을 골라주세요')
      return
    }
    if (d.dir === 'move') {
      if (!d.to) {
        setErr('받은 통장을 골라주세요')
        return
      }
      if (d.to === d.bank) {
        setErr('보낸 통장과 받은 통장이 같습니다')
        return
      }
    }
    setErr('')
    const id = d.id || newId('l')
    /* 손으로 고친다고 해서 이 줄이 어디서 왔는지(src)까지 지우면 안 된다.
       지우면 같은 행사가 지급될 때 장부에 줄이 하나 더 생긴다. */
    const prev = d.id ? byId.get(d.id) : undefined
    const { id: _drop, ...body } = { ...prev, ...d } as LedRowFull & { id?: string }
    void _drop
    await put('ledger', id, { ...body, updatedAt: new Date().toISOString() })
    setDraft(null)
  }

  return (
    <div className="stack">
      {canEdit && draft ? (
        <section className="card">
          <h2>{draft.id ? '거래 고치기' : '거래 넣기'}</h2>
          <div className="row4">
            <div className="field">
              <label htmlFor="ldOn">날짜</label>
              <input
                id="ldOn"
                type="date"
                value={draft.on ?? today()}
                onChange={(e) => setDraft({ ...draft, on: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="ldYm">귀속 월</label>
              <select
                id="ldYm"
                value={draft.ym ?? ''}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    ym: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              >
                <option value="">날짜의 달</option>
                {Array.from({ length: 12 }, (_, k) => k + 1).map((m) => (
                  <option key={m} value={m}>
                    {m}월
                  </option>
                ))}
              </select>
              {/* 총괄표가 이 칸으로 묶는다. 4 월 행사비를 3 월에 미리
                  보내는 일이 잦아서, 날짜와 다른 달을 고를 수 있어야 한다. */}
              <span className="gradefee">총괄에서 셀 달</span>
            </div>
            <div className="field">
              <label htmlFor="ldDir">구분</label>
              <select
                id="ldDir"
                value={draft.dir ?? 'out'}
                onChange={(e) => setDraft({ ...draft, dir: e.target.value as Dir })}
              >
                {(['out', 'in', 'move'] as Dir[]).map((d) => (
                  <option key={d} value={d}>
                    {DIR_LABEL[d]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ldAmt">금액</label>
              <input
                id="ldAmt"
                type="number"
                value={draft.amt ?? ''}
                onChange={(e) => setDraft({ ...draft, amt: Number(e.target.value) })}
                placeholder="0"
              />
            </div>
          </div>

          <div className="row2">
            <div className="field">
              <label htmlFor="ldBank">
                {draft.dir === 'move' ? '보낸 통장' : '통장'}
              </label>
              <select
                id="ldBank"
                value={draft.bank ?? ''}
                onChange={(e) => setDraft({ ...draft, bank: e.target.value })}
              >
                <option value="" />
                {sortedBanks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            {draft.dir === 'move' ? (
              <div className="field">
                <label htmlFor="ldTo">받은 통장</label>
                <select
                  id="ldTo"
                  value={draft.to ?? ''}
                  onChange={(e) => setDraft({ ...draft, to: e.target.value })}
                >
                  <option value="" />
                  {sortedBanks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="field">
                <label htmlFor="ldBiz">사업</label>
                <select
                  id="ldBiz"
                  value={draft.biz ?? ''}
                  onChange={(e) => setDraft({ ...draft, biz: e.target.value })}
                >
                  <option value="" />
                  {lists.biz.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {draft.dir !== 'move' && draft.biz === '다. 예배운영' ? (
            <div className="field">
              <label htmlFor="ldEv">행사</label>
              <select
                id="ldEv"
                value={draft.ev ?? ''}
                onChange={(e) => setDraft({ ...draft, ev: e.target.value })}
              >
                <option value="">— 고르지 않음 —</option>
                {events.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name || '(이름 없음)'}
                    {e.on ? ` · ${e.on}` : ''}
                  </option>
                ))}
              </select>
              <p className="hint" style={{ margin: '6px 0 0' }}>
                행사를 매달아야 「행사별」에서 수지가 나옵니다.
              </p>
            </div>
          ) : null}

          {draft.dir === 'move' ? (
            <p className="hint" style={{ margin: '-4px 0 12px' }}>
              한 번만 넣으시면 보낸 통장에서 빠지고 받은 통장에 더해집니다. 두
              줄로 적지 않으셔도 됩니다.
            </p>
          ) : (
            <div className="row2">
              <div className="field">
                <label htmlFor="ldItem">항목</label>
                {/* 쓰던 이름이 추천으로 뜬다. 새 항목은 그냥 치면 된다 —
                    고르는 칸으로 바꾸면 행사가 생길 때마다 설정에
                    들어가서 항목을 먼저 만들어야 한다. */}
                <input
                  id="ldItem"
                  list="ldItemHints"
                  value={draft.item ?? ''}
                  onChange={(e) => setDraft({ ...draft, item: e.target.value })}
                />
                <datalist id="ldItemHints">
                  {itemNames(ledger, draft.biz).map((it) => (
                    <option key={it} value={it} />
                  ))}
                </datalist>
                <p className="hint" style={{ margin: '6px 0 0' }}>
                  쓰던 이름 그대로 넣으셔야 보고서에서 한 줄로 묶입니다.
                </p>
              </div>
              <div className="field">
                <label htmlFor="ldWay">결제수단</label>
                <select
                  id="ldWay"
                  value={draft.way ?? ''}
                  onChange={(e) => setDraft({ ...draft, way: e.target.value })}
                >
                  <option value="" />
                  {lists.payway.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="field">
            <label htmlFor="ldMemo">적요</label>
            <input
              id="ldMemo"
              value={draft.memo ?? ''}
              onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
            />
          </div>

          {err ? <div className="note n-bad">{err}</div> : null}
          <div className="actions" style={{ marginTop: 10 }}>
            <button className="btn primary" onClick={() => void save()}>
              저장
            </button>
            <button className="btn" onClick={() => setDraft(null)}>
              그만두기
            </button>
          </div>
        </section>
      ) : null}

      <section className="card">
        <div
          className="filterbar"
        >
          <select value={month} onChange={(e) => setParam('month', e.target.value)}>
            <option value="">달 전체</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <select value={bank} onChange={(e) => setParam('bank', e.target.value)}>
            <option value="">통장 전체</option>
            {sortedBanks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select value={biz} onChange={(e) => setParam('biz', e.target.value)}>
            <option value="">사업 전체</option>
            {lists.biz.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          {/* ── 보는 차례 ──
              사업별로 모아 보기, 오래된 것부터, 금액 큰 것부터.
              한 덩어리로 쌓여 있으면 몇 줄이든 안 읽힌다. */}
          <select
            aria-label="보는 차례"
            value={sort}
            onChange={(e) => setParam('sort', e.target.value === 'new' ? '' : e.target.value)}
          >
            {LED_SORTS.map((k) => (
              <option key={k} value={k}>
                {LED_SORT_LABEL[k]}
              </option>
            ))}
          </select>
          <span style={{ flex: 1 }} />
          {canEdit ? (
            <button
              className="btn primary"
              onClick={() => setDraft({ on: today(), dir: 'out', bank: bank || '' })}
            >
              거래 넣기
            </button>
          ) : null}
        </div>

        <div style={{ marginTop: 10, fontSize: 13, color: 'var(--muted)' }}>
          입금 {won(inSum)} · 출금 {won(outSum)} · 차액{' '}
          <b style={{ color: 'var(--ink)' }}>{won(inSum - outSum)}</b>
          {moveN ? ` · 통장 이동 ${moveN}건은 빼고 셌습니다` : ''}
          {bank ? ` · 이 통장 잔액 ${won(
            bankBalance(sortedBanks.find((b) => b.id === bank), bank, ledger),
          )}` : ''}
        </div>
      </section>

      <section className="card">
        {!rows.length ? (
          <div className="empty">
            <strong>거래가 없습니다</strong>
            {month || bank || biz ? '조건에 맞는 거래가 없습니다.' : ''}
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>날짜</th>
                <th>사업</th>
                <th>항목</th>
                <th>적요</th>
                <th>통장</th>
                <th style={{ textAlign: 'right' }}>금액</th>
                {canEdit ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const g = groupOf(r, sort)
                const head =
                  !!g && (i === 0 || groupOf(rows[i - 1], sort) !== g)
                const v = gsum.get(g)
                return (
                <Fragment key={r.id}>
                {head ? (
                  <tr>
                    <th
                      colSpan={cols}
                      style={{
                        textAlign: 'left',
                        background: 'var(--soft, rgba(0,0,0,.035))',
                        fontSize: 12.5,
                        padding: '7px 10px',
                      }}
                    >
                      {g}
                      {v ? (
                        <span
                          style={{
                            color: 'var(--muted)',
                            fontWeight: 400,
                            marginLeft: 8,
                          }}
                        >
                          {v.n}건
                          {v.i ? ` · 입금 ${won(v.i)}` : ''}
                          {v.o ? ` · 출금 ${won(v.o)}` : ''}
                        </span>
                      ) : null}
                    </th>
                  </tr>
                ) : null}
                <tr>
                  <td style={{ whiteSpace: 'nowrap' }}>{r.on}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {r.dir === 'move' ? '통장 이동' : r.biz || '—'}
                  </td>
                  <td>{r.dir === 'move' ? '—' : r.item || '—'}</td>
                  <td>
                    {r.memo || r.party || '—'}
                    {r.src ? (
                      <span
                        style={{ color: 'var(--faint)', fontSize: 12, marginLeft: 6 }}
                      >
                        {/* 어디서 온 줄인지 구분한다. 시트에서 가져온 줄은
                            시트를 고쳐 다시 가져오면 되고, 행사에서 생긴 줄은
                            그 행사를 고쳐야 한다. */}
                        {String(r.src).startsWith('sheet:') ? '시트' : '자동'}
                      </span>
                    ) : null}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {bankName(r.bank)}
                    {r.dir === 'move' ? ` → ${bankName(r.to)}` : ''}
                  </td>
                  <td
                    style={{
                      textAlign: 'right',
                      whiteSpace: 'nowrap',
                      color: r.dir === 'in' ? 'var(--info)' : 'inherit',
                    }}
                  >
                    {r.dir === 'in' ? '+' : r.dir === 'out' ? '−' : ''}
                    {won(r.amt)}
                  </td>
                  {canEdit ? (
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {/* ── 한 번 더 묻는다 ──
                          누르는 즉시 지워지고 있었다. 되돌릴 길이 없는데
                          「고치기」 바로 옆이라, 한 칸 어긋나면 그대로
                          사라진다. 옛 erp.html 은 물었다. 행사 정산표의
                          거래 줄도 묻는다 — 운영 장부만 안 물었다. */}
                      {del === r.id ? (
                        <>
                          <button
                            className="btn danger sm"
                            onClick={() => {
                              setDel('')
                              void remove('ledger', r.id)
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
                          <button className="btn sm" onClick={() => setDraft(r)}>
                            고치기
                          </button>{' '}
                          <button className="btn sm" onClick={() => setDel(r.id)}>
                            지우기
                          </button>
                        </>
                      )}
                    </td>
                  ) : null}
                </tr>
                </Fragment>
                )
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
