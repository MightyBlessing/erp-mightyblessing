/* ─── 행사 화면의 회계 세부내역 ───
   「이거는 이제 세부 항목이 나와야 돼」 — 2026-12-13 회의.

   지금까지 행사 화면에는 팀원 일급 정산표뿐이었다. 매출·공연비·운영비는
   회계 시트에 적고, 보려면 총괄 보고서로 가야 했다. 넣는 자리가 행사
   안에 없으니 행사를 맡은 사람이 자기 행사 숫자를 못 넣었다.

   여기서 넣은 줄은 바로 장부로 간다. 장부에 한 번만 적히고, 총괄은
   그 장부를 보고 묶는다 — 같은 숫자를 두 군데 두지 않는다. */

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useCollection } from '../../hooks/useCollection'
import { newId, patch, put, remove } from '../../services/docs'
import { useLists } from '../conf/lists'
import { evItemsOf, fullItem, guessCode, itemCodes } from './items'
import { parseEvPaste, type PasteRow } from './evpaste'
import { won, today } from '../format'
import { paths } from '../../routes/paths'
import type { LedRowFull } from '../acct/ledger'
import type { Bank, MbEvent } from '../../types/db'

type EvFull = MbEvent & { code?: string }

interface Draft {
  on: string
  dir: 'in' | 'out'
  biz: string
  item: string
  party: string
  amt: string
  bank: string
  memo: string
}

const blank = (biz: string): Draft => ({
  on: today(),
  dir: 'out',
  biz,
  item: '',
  party: '',
  amt: '',
  bank: '',
  memo: '',
})

export function ItemsCard({ ev, ro }: { ev: EvFull; ro: boolean }) {
  const lists = useLists()
  const { rows: ledger } = useCollection<LedRowFull>('ledger')
  const { rows: banks } = useCollection<Bank>('banks')

  const [draft, setDraft] = useState<Draft | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [del, setDel] = useState('')
  const [open, setOpen] = useState('')
  /* 붙여넣기. null 이면 닫혀 있다. */
  const [paste, setPaste] = useState<string | null>(null)
  const [pasteBank, setPasteBank] = useState('')

  const code = String(ev.code ?? '').trim()
  const codes = itemCodes(ledger)
  const guess = code ? '' : guessCode(ev.name ?? '', codes)
  const r = evItemsOf(ev, ledger)
  /* 행사는 「다. 예배운영」으로 잡는 게 보통이다. 목록을 고쳐 뒀으면
     그 목록에서 찾고, 없으면 첫 번째를 쓴다. */
  const bizDef = lists.biz.find((b) => b.includes('예배운영')) ?? lists.biz[0] ?? ''

  /* 이 행사에 이미 쓴 항목들. 치는 대신 고르게 한다 —
     「공연비」와 「공연 비」가 섞이면 총괄에서 두 줄로 갈린다. */
  const seen = r.groups.map((g) => g.item).filter((x) => x !== '항목 없음')

  async function setCode(v: string) {
    setErr('')
    try {
      await patch<EvFull>('events', ev.id, { code: v } as Partial<EvFull>)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  async function save() {
    const d = draft
    if (!d || busy) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.on)) return setErr('날짜를 넣어주세요')
    if (!d.item.trim()) return setErr('세부항목을 넣어주세요')
    if (!(Number(d.amt) > 0)) return setErr('금액을 넣어주세요')
    if (!d.bank) return setErr('통장을 골라주세요')
    setErr('')
    setBusy(true)
    try {
      await put('ledger', newId('l'), {
        on: d.on,
        ym: Number(d.on.slice(5, 7)) || undefined,
        dir: d.dir,
        amt: Math.round(Number(d.amt)),
        bank: d.bank,
        biz: d.biz,
        item: fullItem(code, d.item.trim()),
        party: d.party.trim(),
        memo: d.memo.trim(),
        ev: ev.id,
        /* 지급완료가 쓰는 'ev:<id>' 와 달라야 한다. 같으면 지급 처리가
           이 줄을 자기 줄로 알고 덮어쓴다. */
        src: 'evitem:' + ev.id,
        updatedAt: new Date().toISOString(),
      })
      setDraft(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  /* ── 붙여넣기 ──
     줄의 내용으로 장부 줄의 id 를 만든다. 같은 줄을 다시 붙여넣으면
     같은 id 라 덮어쓰기가 된다 — 고쳐서 다시 붙여넣는 일이 반드시
     생기는데, 그때마다 줄이 늘면 쓸 수가 없다. */
  const pasteId = (r: PasteRow) => `lep_${ev.id}_${r.key}`
  const pres = paste !== null && paste.trim() ? parseEvPaste(paste) : null
  const have = new Set(ledger.map((x) => x.id))
  const good = pres ? pres.rows.filter((x) => !x.why) : []
  const pOver = good.filter((x) => have.has(pasteId(x))).length
  const pNew = good.length - pOver

  async function savePaste() {
    if (!pres || busy) return
    setErr('')
    setBusy(true)
    try {
      for (const r of good) {
        await put('ledger', pasteId(r), {
          on: r.on,
          ym: Number(r.on.slice(5, 7)) || undefined,
          dir: r.dir,
          amt: Math.round(r.amt),
          bank: pasteBank,
          biz: bizDef,
          item: fullItem(code, r.item),
          party: r.party,
          memo: r.memo,
          way: r.way,
          ev: ev.id,
          /* 손으로 넣은 'evitem:' 과 갈라 둔다. 어디서 온 줄인지
             나중에 장부에서 가려낼 수 있어야 한다. */
          src: `evpaste:${ev.id}:${r.key}`,
          updatedAt: new Date().toISOString(),
        })
      }
      setPaste(null)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const bankName = (id?: string) => banks.find((b) => b.id === id)?.name ?? '—'

  return (
    <section className="card">
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ flex: 1 }}>회계 세부내역</span>
        {!ro && !draft && paste === null ? (
          <>
            <button className="btn sm" onClick={() => setPaste('')}>
              붙여넣기
            </button>
            <button
              className="btn primary sm"
              onClick={() => setDraft(blank(bizDef))}
            >
              줄 넣기
            </button>
          </>
        ) : null}
      </h2>

      <p className="hint" style={{ margin: '-4px 0 12px' }}>
        이 행사로 오간 돈을 세부항목별로 봅니다. 여기 넣은 줄은 바로 장부에
        들어가고, 총괄 보고서의 「{code || '행사 코드'}」 묶음에 그대로 뜹니다.
      </p>

      {/* ── 행사 코드 ──
          회계 시트에서 온 과거 줄은 ev 가 비어 있다. 세부항목 앞에 붙은
          코드가 같은 행사라는 유일한 표시라, 코드를 정해 둬야 과거 줄이
          여기로 모인다.

          「행사코드는 어디에 넣어?」 — 2026-12-14. 칸은 여기 있었는데
          그냥 입력칸 하나라 눈에 안 띄었다. 비어 있으면 왜 넣어야
          하는지부터 띄운다. */}
      {!code ? (
        <div className="note n-warn" style={{ margin: '0 0 12px' }}>
          <b>행사 코드를 먼저 정해 주세요.</b> 바로 아래 칸입니다. 코드가
          없으면 이 행사가 총괄 보고서에서 한 묶음으로 안 잡히고, 회계
          시트에서 온 지난 줄도 여기로 안 모입니다.
        </div>
      ) : null}
      <div className="field" style={{ maxWidth: 420 }}>
        <label htmlFor="evCode">
          <b>행사 코드</b> (총괄 세부항목 앞자리)
        </label>
        <input
          id="evCode"
          list="evcodes"
          value={code}
          disabled={ro}
          placeholder="예: 260523_WELOVE화해"
          onChange={(e) => void setCode(e.target.value)}
        />
        <datalist id="evcodes">
          {codes.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </div>

      {guess ? (
        <div className="note n-info" style={{ marginTop: 10 }}>
          장부에 <b>{guess}</b> 라는 코드가 있습니다. 이 행사 같으면 눌러서
          이어 두세요 — 지난 줄들이 여기로 모입니다.
          {!ro ? (
            <div className="actions" style={{ marginTop: 10 }}>
              <button className="btn sm" onClick={() => void setCode(guess)}>
                {guess} 로 두기
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {err ? (
        <div className="note n-bad" style={{ marginTop: 10 }}>
          {err}
        </div>
      ) : null}

      {/* ── 붙여넣기 ──
          「하나하나 다 넣어야 됨」. 시트에서 끌어 복사하면 탭으로 나뉜
          글자가 그대로 온다 — 그걸 그대로 받는다. 넣기 전에 무엇이
          들어가고 무엇이 덮어써지는지 먼저 보여준다. */}
      {paste !== null ? (
        <div
          style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--line)' }}
        >
          <div className="field">
            <label htmlFor="eiPaste">시트에서 긁어서 붙여넣기</label>
            <textarea
              id="eiPaste"
              rows={6}
              value={paste}
              placeholder={'날짜\t세부항목\t거래처\t사용내역\t입출금\t금액'}
              onChange={(e) => setPaste(e.target.value)}
              style={{ fontFamily: 'var(--font-num)', fontSize: 12.5 }}
            />
            <p className="hint" style={{ margin: '6px 0 0' }}>
              머리글 줄을 같이 붙여넣으면 칸 차례가 달라도 알아서 맞춥니다.
              같은 줄을 다시 붙여넣으면 두 번 들어가지 않고 덮어씁니다.
            </p>
          </div>

          <div className="field" style={{ maxWidth: 260 }}>
            <label htmlFor="eiPasteBank">이 줄들이 오간 통장</label>
            <select
              id="eiPasteBank"
              value={pasteBank}
              onChange={(e) => setPasteBank(e.target.value)}
            >
              <option value="">— 고르지 않음 (손익만) —</option>
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          {pres ? (
            <>
              {pres.warn.map((w) => (
                <div key={w} className="note n-info" style={{ marginTop: 10 }}>
                  {w}
                </div>
              ))}
              <div style={{ margin: '12px 0 6px', fontSize: 13 }}>
                넣을 줄 <b>{pNew}</b>개
                {pOver ? ` · 덮어쓸 줄 ${pOver}개` : ''}
                {pres.bad ? ` · 못 읽은 줄 ${pres.bad}개` : ''}
              </div>
              <div className="scroll" style={{ maxHeight: 280 }}>
                <table>
                  <thead>
                    <tr>
                      <th>날짜</th>
                      <th>세부항목</th>
                      <th>거래처</th>
                      <th>사용내역</th>
                      <th style={{ textAlign: 'right' }}>금액</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {pres.rows.map((r) => (
                      <tr key={r.line} style={r.why ? { opacity: 0.55 } : undefined}>
                        <td style={{ whiteSpace: 'nowrap' }}>{r.on || '—'}</td>
                        <td>{r.item || '—'}</td>
                        <td>{r.party || '—'}</td>
                        <td>{r.memo || '—'}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {r.dir === 'in' ? '+' : '−'}
                          {won(r.amt)}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                          {r.why ? (
                            <span style={{ color: 'var(--bad)' }}>{r.why}</span>
                          ) : have.has(pasteId(r)) ? (
                            <span style={{ color: 'var(--muted)' }}>덮어씀</span>
                          ) : (
                            ''
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}

          <div className="actions" style={{ marginTop: 12 }}>
            <button
              className="btn primary"
              disabled={busy || !(pNew + pOver)}
              onClick={() => void savePaste()}
            >
              {busy ? '넣는 중…' : `장부에 ${pNew + pOver}줄 넣기`}
            </button>
            <button
              className="btn"
              disabled={busy}
              onClick={() => {
                setPaste(null)
                setErr('')
              }}
            >
              닫기
            </button>
          </div>
        </div>
      ) : null}

      {draft ? (
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
          <div className="row4">
            <div className="field">
              <label htmlFor="eiOn">날짜</label>
              <input
                id="eiOn"
                type="date"
                value={draft.on}
                onChange={(e) => setDraft({ ...draft, on: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="eiDir">구분</label>
              <select
                id="eiDir"
                value={draft.dir}
                onChange={(e) =>
                  setDraft({ ...draft, dir: e.target.value as 'in' | 'out' })
                }
              >
                <option value="out">지출</option>
                <option value="in">수입</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="eiItem">세부항목</label>
              <input
                id="eiItem"
                list="eiitems"
                value={draft.item}
                placeholder="예: 매출 · 공연비 · 운영비"
                onChange={(e) => setDraft({ ...draft, item: e.target.value })}
              />
              <datalist id="eiitems">
                {[...new Set([...seen, '매출', '공연비', '운영비', '마블'])].map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="eiAmt">금액</label>
              <input
                id="eiAmt"
                type="number"
                inputMode="numeric"
                value={draft.amt}
                onChange={(e) => setDraft({ ...draft, amt: e.target.value })}
              />
            </div>
          </div>
          <div className="row4">
            <div className="field">
              <label htmlFor="eiBank">통장</label>
              <select
                id="eiBank"
                value={draft.bank}
                onChange={(e) => setDraft({ ...draft, bank: e.target.value })}
              >
                <option value="">고르기</option>
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="eiParty">거래처</label>
              <input
                id="eiParty"
                value={draft.party}
                onChange={(e) => setDraft({ ...draft, party: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="eiBiz">사업 구분</label>
              <select
                id="eiBiz"
                value={draft.biz}
                onChange={(e) => setDraft({ ...draft, biz: e.target.value })}
              >
                {lists.biz.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="eiMemo">사용내역</label>
              <input
                id="eiMemo"
                value={draft.memo}
                onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
              />
            </div>
          </div>
          <div className="actions">
            <button className="btn primary" disabled={busy} onClick={() => void save()}>
              {busy ? '넣는 중…' : '장부에 넣기'}
            </button>
            <button className="btn" disabled={busy} onClick={() => setDraft(null)}>
              취소
            </button>
            <span className="hint" style={{ marginLeft: 6 }}>
              {code
                ? `세부항목은 「${code}_○○」으로 들어갑니다.`
                : '행사 코드가 비어 있어 세부항목만 들어갑니다.'}
            </span>
          </div>
        </div>
      ) : null}

      {!r.rows.length ? (
        <div className="empty" style={{ padding: '24px 8px' }}>
          <strong>아직 세부내역이 없습니다</strong>
          {code
            ? '「줄 넣기」로 매출과 지출을 넣으면 총괄 보고서에 바로 잡힙니다.'
            : '행사 코드를 정해 두면 회계 시트에서 온 지난 줄도 여기로 모입니다.'}
        </div>
      ) : (
        <>
          <div className="scroll" style={{ marginTop: 14 }}>
            <table>
              <thead>
                <tr>
                  <th>세부항목</th>
                  <th className="num">수입</th>
                  <th className="num">지출</th>
                  <th className="num">합계</th>
                </tr>
              </thead>
              <tbody>
                {r.groups.map((g) => (
                  <tr
                    key={g.item}
                    onClick={() => setOpen(open === g.item ? '' : g.item)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td>
                      <span style={{ color: 'var(--faint)', marginRight: 6 }}>
                        {open === g.item ? '▾' : '▸'}
                      </span>
                      {g.item}
                      <span style={{ color: 'var(--faint)', fontSize: 12, marginLeft: 6 }}>
                        {g.rows.length}줄
                      </span>
                    </td>
                    <td className="num">{g.inn ? won(g.inn) : ''}</td>
                    <td className="num">{g.out ? won(g.out) : ''}</td>
                    <td className="num" style={{ color: g.net < 0 ? 'var(--bad)' : undefined }}>
                      {won(g.net)}
                    </td>
                  </tr>
                ))}
                <tr>
                  <th>합계</th>
                  <th className="num">{won(r.inn)}</th>
                  <th className="num">{won(r.out)}</th>
                  <th className="num">{won(r.net)}</th>
                </tr>
              </tbody>
            </table>
          </div>

          {open ? (
            <div className="scroll" style={{ marginTop: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>날짜</th>
                    <th>거래처 · 내역</th>
                    <th>통장</th>
                    <th className="num">금액</th>
                    {!ro ? <th /> : null}
                  </tr>
                </thead>
                <tbody>
                  {(r.groups.find((g) => g.item === open)?.rows ?? []).map((x) => (
                    <tr key={x.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{x.on}</td>
                      <td>
                        {x.party || '—'}
                        {x.memo ? (
                          <span style={{ color: 'var(--faint)', marginLeft: 6 }}>
                            {x.memo}
                          </span>
                        ) : null}
                      </td>
                      <td style={{ color: 'var(--muted)' }}>{bankName(x.bank)}</td>
                      <td className="num">
                        {x.dir === 'in' ? '+' : '−'}
                        {won(Number(x.amt) || 0)}
                      </td>
                      {!ro ? (
                        <td style={{ width: 110 }}>
                          {del === x.id ? (
                            <>
                              <button
                                className="btn danger sm"
                                onClick={() => {
                                  setDel('')
                                  void remove('ledger', x.id)
                                }}
                              >
                                지움
                              </button>{' '}
                              <button className="btn sm" onClick={() => setDel('')}>
                                취소
                              </button>
                            </>
                          ) : (
                            <button className="btn sm" onClick={() => setDel(x.id)}>
                              지우기
                            </button>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <p className="hint" style={{ marginTop: 10 }}>
            항목 줄을 누르면 그 안의 거래가 펼쳐집니다. 고치는 것은{' '}
            <Link to={paths.acct('book', { ev: ev.id })} style={{ textDecoration: 'underline' }}>
              장부
            </Link>
            에서 합니다.
          </p>
        </>
      )}
    </section>
  )
}
