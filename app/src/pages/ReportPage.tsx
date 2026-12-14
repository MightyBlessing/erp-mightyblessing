import { useState } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { useCollection } from '../hooks/useCollection'
import { reportTabs, paths, type ReportTab } from '../routes/paths'
import { whRows, whPeople, whDue } from '../features/report/withholding'
import {
  filterLedger, sumLedger, ledgerMonths, bankBalance, type LedRowFull,
} from '../features/acct/ledger'
import {
  totalOf, lastMonth, ofYear, rowYear, type ByMonth, type GroupTotal,
} from '../features/report/total'
import { useYear, YearPick } from '../features/report/YearPick'
import { DetailTab } from '../features/report/DetailTab'
import { TaxTab } from '../features/report/TaxTab'
import { saveXlsx } from '../features/report/xlsx'
import { totalSheets, fileName } from '../features/report/exports'
import { useLists } from '../features/conf/lists'
import { won, thisMonth, num } from '../features/format'
import type { Bank, MbEvent, Person } from '../types/db'

export function ReportPage() {
  const { tab } = useParams<{ tab: string }>()
  const ok = (reportTabs as readonly string[]).includes(tab ?? '')
  const t = tab as ReportTab
  if (!ok) return <Navigate to={paths.report()} replace />

  return (
    <div className="stack">
      {t === 'total' ? <TotalTab /> : null}
      {t === 'detail' ? <DetailTab /> : null}
      {t === 'tax' ? <TaxTab /> : null}
      {t === 'pl' ? <PlTab /> : null}
      {t === 'wh' ? <WhTab /> : null}
    </div>
  )
}

/* ── 총괄 ──
   회계 시트의 「2026년」 탭과 같은 표다. 사업별 입금·출금을 달로
   늘어놓고 맨 아래에 월 누계를 깐다. 묶는 기준은 날짜가 아니라
   귀속 월이다 — 까닭은 features/report/total.ts 에 적어 두었다. */

/* 사업 이름과 입금·출금 딱지는 줄바꿈을 막는다. 안 막으면 달 칸이
   가로를 다 가져가서 「가. 운영비」가 글자마다 줄이 바뀐다. */
const NAME = { fontWeight: 600, verticalAlign: 'top', whiteSpace: 'nowrap' } as const
const LBL = { color: 'var(--muted)', whiteSpace: 'nowrap' } as const
/* 사업 이름을 누르면 세부항목이 펴진다. 눌리는 자리인 건 세모로
   알리고, 글자는 제목 그대로 둔다 — 밑줄을 치면 표가 시끄러워진다. */
const BIZBTN = {
  border: 0,
  background: 'transparent',
  font: 'inherit',
  fontWeight: 600,
  color: 'inherit',
  cursor: 'pointer',
  padding: 0,
  whiteSpace: 'nowrap',
} as const
/* 세부항목은 한 칸 들여서 사업 밑이라는 걸 보인다. */
const ITEM = {
  paddingLeft: 18,
  color: 'var(--muted)',
  whiteSpace: 'nowrap',
} as const
/* 행사 밑의 항목은 한 칸 더 들인다. 들여쓰기가 같으면 행사와 항목이
   같은 층으로 보여서, 매출이 행사 하나인 줄 안다. */
const SUBITEM = {
  paddingLeft: 36,
  color: 'var(--faint)',
  whiteSpace: 'nowrap',
} as const
const GRPBTN = {
  border: 0,
  background: 'transparent',
  font: 'inherit',
  color: 'inherit',
  cursor: 'pointer',
  padding: 0,
  whiteSpace: 'nowrap',
} as const

/* 숫자에서 내역으로 건너가는 길. 총괄은 「가. 운영비 2,046,417원」까지만
   말해 주고, 그게 무엇이었는지는 사용내역 탭에 있다. 글자를 작게 두어
   사업 이름과 섞이지 않게 한다. */
const GO = {
  marginLeft: 8,
  fontSize: 11.5,
  fontWeight: 400,
  color: 'var(--muted)',
  whiteSpace: 'nowrap',
} as const

/** 0 은 점 하나로. 빈 칸이 수십 개면 숫자가 안 읽힌다. */
function cell(n: number) {
  if (!n) return <span style={{ color: 'var(--faint)' }}>·</span>
  return (
    <span style={{ color: n < 0 ? 'var(--bad)' : undefined }}>{won(n)}</span>
  )
}

function Cells({ v, upto }: { v: ByMonth; upto: number }) {
  return (
    <>
      {v.slice(0, upto).map((x, k) => (
        <td key={k} className="num">
          {cell(x)}
        </td>
      ))}
    </>
  )
}

/* 이월금액은 옛 앱이 open, 새 앱이 opening 으로 적었다. 둘 다 읽는다 —
   bankBalance 도 같은 식이다. 한쪽만 읽으면 잔액이 조용히 0 이 된다. */
type BankOpen = Bank & { open?: number }

function TotalTab() {
  const { rows: ledger } = useCollection<LedRowFull>('ledger')
  const { rows: banks } = useCollection<Bank>('banks')
  const lists = useLists()
  const { year, years, setYear } = useYear(ledger)
  const rows = ofYear(ledger, year)

  /* 누계는 이월금액에서 출발한다. 그래야 마지막 달 누계가 통장 잔액
     합계와 같아지고, 둘이 다르면 어디가 어긋났는지 바로 보인다.
     해를 고를 수 있게 되면서 출발점에 지난 해들의 수지를 더한다 —
     안 더하면 2027 년 누계가 2026 년 벌이를 빼고 시작한다. */
  const banksOpen = banks.reduce(
    (a, b) => a + num((b as BankOpen).open ?? b.opening, 0),
    0,
  )
  let before = 0
  for (const r of ledger) {
    if (r.dir === 'move') continue
    const y = rowYear(r)
    if (!y || y >= year) continue
    before += (r.dir === 'in' ? 1 : -1) * num(r.amt, 0)
  }
  const opening = banksOpen + before

  const bal = banks.map((b) => ({ b, v: bankBalance(b, b.id, ledger) }))
  const balAll = bal.reduce((a, x) => a + x.v, 0)
  const t = totalOf(rows, lists.biz, opening)
  const upto = Math.max(lastMonth(t), 1)
  /* 잔액 견주기는 가장 나중 해에서만 뜻이 있다. 지난 해를 열어 두면
     그 뒤에 오간 돈이 빠져 있으니 당연히 다르고, 그 빨간 글은 거짓말이다. */
  const latest = !years.length || year === years[0]

  if (!ledger.length) {
    return (
      <section className="card">
        <div className="empty">
          <strong>아직 볼 게 없습니다</strong>
          장부에 거래가 쌓이면 사업별로 한 해가 한 장에 들어옵니다.
        </div>
      </section>
    )
  }

  const head = Array.from({ length: upto }, (_, k) => k + 1)

  return (
    <>
      <section className="card">
        <h2>
          총괄
          <span className="gradefee" style={{ marginLeft: 8 }}>
            회계 시트의 해마다 있는 탭과 같은 표입니다
          </span>
        </h2>
        <div className="filterbar" style={{ marginBottom: 12 }}>
          <YearPick year={year} years={years} setYear={setYear} />
          <span style={{ color: 'var(--muted)', fontSize: 13 }}>
            {rows.length}줄
          </span>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th style={NAME}>사업</th>
                <th style={LBL} />
                <th className="num">합계</th>
                {head.map((m) => (
                  <th key={m} className="num">
                    {m}월
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.biz.map((b) => (
                <Biz key={b.biz} b={b} year={year} upto={upto} />
              ))}
              <tr>
                <th colSpan={2} style={{ whiteSpace: 'nowrap' }}>합계</th>
                <th className="num" style={{ color: t.netAll < 0 ? 'var(--bad)' : undefined }}>
                  {won(t.netAll)}
                </th>
                {t.net.slice(0, upto).map((x, k) => (
                  <th key={k} className="num">
                    {cell(x)}
                  </th>
                ))}
              </tr>
              <tr>
                {/* 누계 칸에는 합계를 안 적는다. 그 달까지 쌓인 값이라
                    「합계」라는 말이 안 맞는다. 대신 출발점을 적어 둔다. */}
                <td colSpan={2} style={LBL}>
                  월 누계
                </td>
                {/* 출발점은 칸에 안 적는다. 「14,000,000원부터」 같은 글이
                    들어가면 그 칸이 넓어져서 달 칸이 밀린다. 밑에 적는다. */}
                <td />
                <Cells v={t.running} upto={upto} />
              </tr>
            </tbody>
          </table>
        </div>
        {t.noBiz ? (
          <p className="hint" style={{ marginTop: 8 }}>
            사업명이 비어 있는 줄이 {t.noBiz}개 있습니다. 「(사업 없음)」에 모아
            두었습니다 — 장부에서 사업명을 채우면 제자리로 갑니다.
          </p>
        ) : null}
        <p className="hint" style={{ marginTop: 8 }}>
          월 누계는{' '}
          {before
            ? `${year}년이 시작될 때의 잔액 ${won(t.opening)}(통장 이월금액 + 지난 해들의 수지)`
            : `통장 이월금액 합계 ${won(t.opening)}`}
          에서 출발합니다. 달은
          거래가 일어난 날이 아니라 그 돈이 속한 달(장부의 「귀속 월」)로
          묶습니다. 통장 이동은 수입도 지출도 아니라 빼고 셉니다. 환불처럼
          금액이 마이너스인 줄은 반대쪽으로 넘겨서 셉니다 — 시트는 적힌
          칸에 음수로 두기 때문에, 입금·출금 칸 하나하나는 시트와 다를 수
          있지만 합계와 누계는 같습니다.
        </p>
        <div className="actions" style={{ marginTop: 10 }}>
          {/* 화면에 뜬 표 그대로. 세부항목은 접혀 있어도 다 담긴다 —
              펴 둔 것만 담기면 파일을 받은 쪽이 빠진 줄을 못 알아챈다. */}
          <button
            className="btn sm"
            onClick={() =>
              saveXlsx(
                fileName('마이티블레싱', '총괄', year),
                totalSheets(t, upto),
              )
            }
          >
            엑셀로 내려받기
          </button>
        </div>
      </section>

      <section className="card">
        <h2>통장 잔액</h2>
        <table>
          <tbody>
            {bal.map(({ b, v }) => (
              <tr key={b.id}>
                <td style={{ whiteSpace: 'nowrap' }}>{b.name}</td>
                <td style={{ color: 'var(--muted)' }}>{b.no ?? ''}</td>
                <td className="num">{won(v)}</td>
              </tr>
            ))}
            <tr>
              <th colSpan={2}>합계</th>
              <th className="num">{won(balAll)}</th>
            </tr>
          </tbody>
        </table>
        {/* 둘이 다르면 장부 어딘가가 통장과 어긋난 것이다. 맞을 때는
            굳이 말하지 않는다 — 늘 뜨는 글은 읽히지 않는다. */}
        {!latest || balAll === t.running[Math.max(upto - 1, 0)] ? null : (
          <p className="hint" style={{ marginTop: 8, color: 'var(--bad)' }}>
            월 누계의 마지막 값({won(t.running[Math.max(upto - 1, 0)])})과 통장
            잔액 합계({won(balAll)})가 다릅니다. 통장의 이월금액이나 장부 줄
            어딘가가 어긋나 있습니다.
          </p>
        )}
      </section>
    </>
  )
}

function Grp({
  g, biz, year, upto,
}: { g: GroupTotal; biz: string; year: string; upto: number }) {
  const [open, setOpen] = useState(false)
  const kids = g.items.length
  return (
    <>
      <tr>
        <td colSpan={2} style={ITEM}>
          {kids ? (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              style={GRPBTN}
              aria-expanded={open}
              title="항목 펴고 접기"
            >
              <span style={{ fontSize: 10 }}>{open ? '▾' : '▸'}</span> {g.group}
            </button>
          ) : (
            g.group
          )}
          <Link
            style={GO}
            to={paths.report('detail', { year, biz, item: g.group })}
            title="이 항목의 거래를 하나씩 보기"
          >
            내역
          </Link>
        </td>
        <td className="num">{cell(g.netAll)}</td>
        <Cells v={g.net} upto={upto} />
      </tr>
      {open
        ? g.items.map((it) => (
            <tr key={it.item}>
              <td colSpan={2} style={SUBITEM}>
                {it.item}
                <Link
                  style={GO}
                  to={paths.report('detail', {
                    year,
                    biz,
                    /* 장부에 적힌 세부항목은 「행사코드_항목」 한 칸이다.
                       화면에서는 둘로 쪼개 보이지만 거를 때는 붙여야 한다. */
                    item: g.group + '_' + it.item,
                  })}
                  title="이 항목의 거래를 하나씩 보기"
                >
                  내역
                </Link>
              </td>
              <td className="num">{cell(it.netAll)}</td>
              <Cells v={it.net} upto={upto} />
            </tr>
          ))
        : null}
    </>
  )
}

function Biz({
  b, year, upto,
}: { b: ReturnType<typeof totalOf>['biz'][number]; year: string; upto: number }) {
  /* 세부항목은 접어 둔다. 「가. 운영비」만 해도 열두 가지라
     다 펴 두면 사업 네 줄을 찾는 데 화면을 한참 내려야 한다. */
  const [open, setOpen] = useState(false)
  return (
    <>
      <tr>
        <td rowSpan={3} style={NAME}>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            style={BIZBTN}
            aria-expanded={open}
            title="세부항목 펴고 접기"
          >
            <span style={{ color: 'var(--muted)', fontSize: 10 }}>
              {open ? '▾' : '▸'}
            </span>{' '}
            {b.biz}
          </button>
          <Link
            style={GO}
            to={paths.report('detail', { year, biz: b.biz })}
            title="이 사업의 사용내역을 통으로 보기"
          >
            내역
          </Link>
        </td>
        <td style={LBL}>입금</td>
        <td className="num">{cell(b.inAll)}</td>
        <Cells v={b.inSum} upto={upto} />
      </tr>
      <tr>
        <td style={LBL}>출금</td>
        <td className="num">{cell(b.outAll)}</td>
        <Cells v={b.outSum} upto={upto} />
      </tr>
      <tr>
        <td style={{ ...LBL, color: undefined, fontWeight: 600 }}>합계</td>
        <td className="num" style={{ fontWeight: 600 }}>
          {cell(b.netAll)}
        </td>
        {b.net.slice(0, upto).map((x, k) => (
          <td key={k} className="num" style={{ fontWeight: 600 }}>
            {cell(x)}
          </td>
        ))}
      </tr>
      {/* 세부항목 줄은 입금·출금을 따로 적지 않고 수지만 적는다.
          항목 하나에 세 줄씩이면 운영비만 서른여섯 줄이 된다.
          항목 수지를 다 더하면 바로 위의 사업 합계와 같다.

          시트의 「다. 예배운영」 탭처럼 행사로 한 번 더 묶는다.
          안 묶으면 행사 스무 개의 항목 여든 줄이 한꺼번에 쏟아지고,
          한 행사가 얼마를 남겼는지는 거기서 직접 더해야 한다. */}
      {open
        ? b.groups.map((g) => (
            <Grp key={g.group} g={g} biz={b.biz} year={year} upto={upto} />
          ))
        : null}
    </>
  )
}

/** 달마다 들어온 돈과 나간 돈. 통장 이동은 빼고 센다. */
function PlTab() {
  const { rows: all } = useCollection<LedRowFull>('ledger')
  const { year, years, setYear } = useYear(all)
  const ledger = ofYear(all, year)
  const months = ledgerMonths(ledger)

  if (!all.length) {
    return (
      <section className="card">
        <div className="empty">
          <strong>아직 볼 게 없습니다</strong>
          장부에 거래가 쌓이면 달마다 남았는지 밑졌는지 나옵니다.
        </div>
      </section>
    )
  }

  const rows = months.map((m) => {
    const s = sumLedger(filterLedger(ledger, { month: m }))
    return { m, ...s, bal: s.inSum - s.outSum }
  })
  const T = rows.reduce(
    (a, r) => ({ inSum: a.inSum + r.inSum, outSum: a.outSum + r.outSum }),
    { inSum: 0, outSum: 0 },
  )

  return (
    <section className="card">
      <h2>달별 손익</h2>
      <div className="filterbar" style={{ marginBottom: 12 }}>
        <YearPick year={year} years={years} setYear={setYear} />
      </div>
      {!months.length ? (
        <div className="empty">
          <strong>{year}년에는 거래가 없습니다</strong>
        </div>
      ) : null}
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>달</th>
              <th className="num">들어온 돈</th>
              <th className="num">나간 돈</th>
              <th className="num">남음</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.m}>
                <td>{r.m}</td>
                <td className="num">{won(r.inSum)}</td>
                <td className="num">{won(r.outSum)}</td>
                <td
                  className="num"
                  style={{ fontWeight: 600, color: r.bal < 0 ? 'var(--bad)' : undefined }}
                >
                  {won(r.bal)}
                </td>
              </tr>
            ))}
            <tr>
              <th>합계</th>
              <th className="num">{won(T.inSum)}</th>
              <th className="num">{won(T.outSum)}</th>
              <th
                className="num"
                style={{ color: T.inSum - T.outSum < 0 ? 'var(--bad)' : undefined }}
              >
                {won(T.inSum - T.outSum)}
              </th>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint" style={{ marginTop: 10 }}>
        통장 사이 이동은 수입도 지출도 아니라서 빼고 셌습니다.
      </p>
    </section>
  )
}

function WhTab() {
  const { rows: events } = useCollection<MbEvent>('events')
  const { byId: people } = useCollection<Person>('people')
  const [sp, setSp] = useSearchParams()

  /* 지급일이 있는 달들. 지급일이 없는 정산은 여기 안 뜬다 —
     그게 바로 신고에서 빠지는 건이라, 아래에 따로 적어 둔다. */
  const paidMonths = [
    ...new Set(
      events
        .filter((e) => e.status === 'paid' && e.paidOn)
        .map((e) => String(e.paidOn).slice(0, 7)),
    ),
  ]
    .sort()
    .reverse()

  const ym = sp.get('month') ?? (paidMonths[0] ?? thisMonth())

  function setMonth(v: string) {
    const next = new URLSearchParams(sp)
    next.set('month', v)
    setSp(next, { replace: true })
  }

  const rows = whRows(
    events,
    ym,
    (ev) => String(ev.paidOn ?? ''),
    (pid) => people.get(pid)?.name ?? '',
  )
  const ppl = whPeople(rows)
  const total = rows.reduce((a, r) => a + r.amount, 0)
  const sumInc = ppl.reduce((a, o) => a + o.inc, 0)
  const sumLoc = ppl.reduce((a, o) => a + o.loc, 0)

  /* 지급 완료인데 지급일이 없는 정산. 이게 있으면 신고에서 빠진다. */
  const noDate = events.filter((e) => e.status === 'paid' && !e.paidOn)

  return (
    <div className="stack">
      <section className="card">
        <div className="filterbar">
          <select value={ym} onChange={(e) => setMonth(e.target.value)}>
            {(paidMonths.includes(ym) ? paidMonths : [ym, ...paidMonths]).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <span style={{ color: 'var(--muted)', fontSize: 13 }}>
            신고 기한 <b style={{ color: 'var(--ink)' }}>{whDue(ym)}</b>
          </span>
        </div>
        <div style={{ marginTop: 10, fontSize: 13, color: 'var(--muted)' }}>
          지급 {won(total)} · 소득세 {won(sumInc)} · 지방소득세 {won(sumLoc)} · 합계{' '}
          <b style={{ color: 'var(--ink)' }}>{won(sumInc + sumLoc)}</b>
        </div>
        <div className="note n-info" style={{ marginTop: 10, fontSize: 12.5 }}>
          마블은 3.3%를 떼지 않고 전액 보냅니다. 그래서 이 세금은 받는
          사람에게서 뗀 돈이 아니라 <b>회사가 내야 할 돈</b>입니다.
        </div>
      </section>

      {noDate.length ? (
        <div className="note n-warn">
          <b>지급일이 없는 정산이 {noDate.length}건 있습니다.</b>
          <br />
          지급일이 없으면 어느 달 신고에 넣을지 알 수 없어서 이 표에 안
          올라옵니다 — 그대로 두면 신고에서 빠집니다.
          <ul style={{ margin: '8px 0 0 18px' }}>
            {noDate.map((e) => (
              <li key={e.id}>{e.name || '(이름 없음)'}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <section className="card">
        <h2>지급명세서 · 사람별</h2>
        {!ppl.length ? (
          <div className="empty">
            <strong>{ym}에 이체된 사례비가 없습니다</strong>
          </div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>이름</th>
                  <th className="num">건수</th>
                  <th className="num">지급액</th>
                  <th className="num">소득세</th>
                  <th className="num">지방소득세</th>
                  <th>행사</th>
                </tr>
              </thead>
              <tbody>
                {ppl.map((o) => (
                  <tr key={o.key}>
                    <td>
                      {o.name}
                      {!o.pid ? (
                        <div style={{ fontSize: 11.5, color: 'var(--warn)' }}>
                          명부에 없음
                        </div>
                      ) : null}
                    </td>
                    <td className="num">{o.n}</td>
                    <td className="num">{won(o.amount)}</td>
                    <td className="num">
                      {won(o.inc)}
                      {o.fixed ? (
                        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                          손으로 고침
                        </div>
                      ) : null}
                    </td>
                    <td className="num">{won(o.loc)}</td>
                    <td style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      {o.evList.join(', ')}
                    </td>
                  </tr>
                ))}
                <tr>
                  <th>합계</th>
                  <th className="num">{rows.length}</th>
                  <th className="num">{won(total)}</th>
                  <th className="num">{won(sumInc)}</th>
                  <th className="num">{won(sumLoc)}</th>
                  <th />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
