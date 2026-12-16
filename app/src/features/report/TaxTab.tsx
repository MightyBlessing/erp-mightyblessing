/* ─── 세무 자료 ───
   세무사에게 보낼 꾸러미를 한 화면에 모은다. 지금은 반기마다 회계
   시트를 손으로 추려 보내는데, 그때마다 어느 탭을 어디까지 보냈는지
   기억에 기댄다. 단추 하나로 같은 묶음이 나와야 한다.

   셈하는 법은 features/report/tax.ts 에 적어 두었다 — 부가세액을
   왜 셈하지 않는지도 거기 있다. */

import { useSearchParams } from 'react-router-dom'
import { useCollection } from '../../hooks/useCollection'
import { won } from '../format'
import { saveXlsx } from './xlsx'
import { taxSheets, fileName, type WhMonth } from './exports'
import { ofYear } from './total'
import { useYear, YearPick } from './YearPick'
import {
  taxBook,
  termYms,
  TERMS,
  TERM_LABEL,
  TERM_DUE,
  type Term,
} from './tax'
import { whRows, whPeople } from './withholding'
import type { LedRowFull } from '../acct/ledger'
import type { Bank, MbEvent, Person } from '../../types/db'

const TH = { whiteSpace: 'nowrap' } as const

function isTerm(v: string): v is Term {
  return v === 'h1' || v === 'h2' || v === 'year'
}

export function TaxTab() {
  const { rows: all } = useCollection<LedRowFull>('ledger')
  const { rows: banks } = useCollection<Bank>('banks')
  const { rows: events } = useCollection<MbEvent>('events')
  const { byId: people } = useCollection<Person>('people')

  const [sp, setSp] = useSearchParams()
  const got = sp.get('term') ?? ''
  /* 아무것도 안 고르면 지금 지나고 있는 기를 연다. 12 월에 열면
     1~6 월이 먼저 뜨는 건 거의 언제나 틀린 짐작이다. */
  const term: Term = isTerm(got) ? got : new Date().getMonth() < 6 ? 'h1' : 'h2'

  function setTerm(v: Term) {
    const next = new URLSearchParams(sp)
    next.set('term', v)
    setSp(next, { replace: true })
  }

  const { year, years, setYear } = useYear(all)
  const ledger = ofYear(all, year)
  const b = taxBook(ledger, term)
  const bankName = (id?: string) => banks.find((x) => x.id === id)?.name ?? '—'

  /* 원천세는 달마다 신고한다. 반기를 통째로 더해 세금을 매기면
     내림이 한 번만 일어나 실제 신고액과 몇백 원씩 어긋난다. */
  const wh: WhMonth[] = termYms(year, term)
    .map((ym) => ({
      ym,
      people: whPeople(
        whRows(
          events,
          ym,
          (ev) => String(ev.paidOn ?? ''),
          (pid) => people.get(pid)?.name ?? '',
        ),
      ),
    }))
    .filter((m) => m.people.length)

  const whAmt = wh.reduce(
    (a, m) => a + m.people.reduce((x, p) => x + p.amount, 0),
    0,
  )
  const whTax = wh.reduce(
    (a, m) => a + m.people.reduce((x, p) => x + p.inc + p.loc, 0),
    0,
  )

  function download() {
    saveXlsx(
      fileName('마이티블레싱', '세무자료', year, TERM_LABEL[term].split(' ')[0]),
      taxSheets({ year, term, book: b, bankName, wh }),
    )
  }

  if (!all.length) {
    return (
      <section className="card">
        <div className="empty">
          <strong>아직 볼 게 없습니다</strong>
          장부에 거래가 쌓이면 기간을 골라 한 묶음으로 내려받을 수 있습니다.
        </div>
      </section>
    )
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="filterbar">
          <YearPick year={year} years={years} setYear={setYear} />
          {TERMS.map((t) => (
            <button
              key={t}
              className={'btn sm' + (term === t ? ' primary' : '')}
              onClick={() => setTerm(t)}
            >
              {TERM_LABEL[t]}
            </button>
          ))}
          <span style={{ flex: 1 }} />
          <button className="btn primary" onClick={download}>
            엑셀로 내려받기
          </button>
        </div>
        <p className="hint" style={{ marginTop: 10, marginBottom: 0 }}>
          {year}년 · 부가세 신고 기한 <b>{TERM_DUE[term]}</b> · 파일에는 시트
          넷이 들어갑니다 — 요약 · 매출 · 매입 · 사례비.
        </p>
      </section>

      <section className="card">
        <h2>이 기간의 돈</h2>
        <table>
          <tbody>
            <tr>
              <td style={TH}>매출 (들어온 돈)</td>
              <td className="num">{won(b.salesSum)}</td>
              <td style={{ color: 'var(--muted)' }}>{b.sales.length}건</td>
            </tr>
            <tr>
              <td style={TH}>매입 (나간 돈)</td>
              <td className="num">{won(b.buysSum)}</td>
              <td style={{ color: 'var(--muted)' }}>{b.buys.length}건</td>
            </tr>
            <tr>
              <th style={TH}>수지</th>
              <th
                className="num"
                style={{
                  color: b.salesSum - b.buysSum < 0 ? 'var(--bad)' : undefined,
                }}
              >
                {won(b.salesSum - b.buysSum)}
              </th>
              <th />
            </tr>
          </tbody>
        </table>
        <div className="note n-info" style={{ marginTop: 12, fontSize: 12.5 }}>
          매입 가운데 <b>증빙으로 적힌 것</b>이 {won(b.proofSum)}, 증빙이 없는
          것이 {won(b.noProofSum)}입니다. 결제방법 이름으로 가린 것입니다
          (세금계산서 · 현금영수증 · 카드). 같은 카드로 긁어도 면세 품목이면
          공제가 안 되니, 공제액은 세무사가 정합니다.
        </div>
      </section>

      <section className="card">
        <h2>결제방법별</h2>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th style={TH}>결제방법</th>
                <th className="num">매출 건수</th>
                <th className="num">매출</th>
                <th className="num">매입 건수</th>
                <th className="num">매입</th>
                <th style={TH}>증빙</th>
              </tr>
            </thead>
            <tbody>
              {[...new Set([...b.salesBy, ...b.buysBy].map((g) => g.way))].map(
                (way) => {
                  const s = b.salesBy.find((g) => g.way === way)
                  const u = b.buysBy.find((g) => g.way === way)
                  const proof = (s ?? u)?.proof
                  return (
                    <tr key={way}>
                      <td style={TH}>{way}</td>
                      <td className="num">{s?.n ?? ''}</td>
                      <td className="num">{s ? won(s.sum) : ''}</td>
                      <td className="num">{u?.n ?? ''}</td>
                      <td className="num">{u ? won(u.sum) : ''}</td>
                      <td style={{ ...TH, color: 'var(--muted)' }}>
                        {proof ? '증빙' : ''}
                      </td>
                    </tr>
                  )
                },
              )}
              <tr>
                <th style={TH}>합계</th>
                <th className="num">{b.sales.length}</th>
                <th className="num">{won(b.salesSum)}</th>
                <th className="num">{b.buys.length}</th>
                <th className="num">{won(b.buysSum)}</th>
                <th />
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>사업별</h2>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th style={TH}>사업</th>
                <th className="num">입금</th>
                <th className="num">출금</th>
                <th className="num">수지</th>
              </tr>
            </thead>
            <tbody>
              {b.byBiz.map((x) => (
                <tr key={x.biz}>
                  <td style={TH}>{x.biz}</td>
                  <td className="num">{won(x.inSum)}</td>
                  <td className="num">{won(x.outSum)}</td>
                  <td
                    className="num"
                    style={{ color: x.net < 0 ? 'var(--bad)' : undefined }}
                  >
                    {won(x.net)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>
          사례비 (원천세)
          <span className="gradefee" style={{ marginLeft: 8 }}>
            달마다 따로 셉니다
          </span>
        </h2>
        {!wh.length ? (
          <div className="empty">
            <strong>이 기간에 이체된 사례비가 없습니다</strong>
          </div>
        ) : (
          <>
            <table>
              <tbody>
                {wh.map((m) => {
                  const amt = m.people.reduce((a, p) => a + p.amount, 0)
                  const tax = m.people.reduce((a, p) => a + p.inc + p.loc, 0)
                  return (
                    <tr key={m.ym}>
                      <td style={TH}>{m.ym}</td>
                      <td style={{ color: 'var(--muted)' }}>
                        {m.people.length}명
                      </td>
                      <td className="num">{won(amt)}</td>
                      <td className="num" style={{ color: 'var(--muted)' }}>
                        세금 {won(tax)}
                      </td>
                    </tr>
                  )
                })}
                <tr>
                  <th style={TH}>합계</th>
                  <th />
                  <th className="num">{won(whAmt)}</th>
                  <th className="num">{won(whTax)}</th>
                </tr>
              </tbody>
            </table>
            <p className="hint" style={{ marginTop: 10 }}>
              엑셀의 「사례비」 시트에는 주민등록번호 칸이 비어 있습니다. ERP
              에는 주민등록번호를 저장하지 않습니다 — 그 칸은 세무사가
              채웁니다.
            </p>
          </>
        )}
      </section>

      <div className="note n-warn">
        <b>부가세액은 셈하지 않았습니다.</b>
        <br />
        장부에는 받은 돈 전체만 적혀 있고 공급가액과 세액이 나뉘어 있지
        않습니다. 면세·영세율 건도 섞여 있습니다. 10/11 로 나눠 적어 보내면
        틀린 숫자를 자신 있게 보내는 셈이 됩니다. 이 화면은 세무사가 묻는
        것 — 기간의 매출·매입과 증빙 — 까지만 셉니다. 세무사에게서 받은
        서식이 있으면 칸을 그대로 맞춰 드릴 수 있습니다.
      </div>
    </div>
  )
}
