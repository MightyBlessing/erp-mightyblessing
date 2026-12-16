/* ─── 내려받을 표 만들기 ───
   화면에 뜬 것과 같은 표를 엑셀 시트로 옮긴다. 화면에서 떼어내 둔
   까닭은 총괄과 같다 — 세무사에게 보내는 파일이라 칸 하나가 밀리면
   한참 뒤에 되묻는 전화가 온다. 테스트가 붙어 있어야 한다.

   금액은 입금·출금 두 칸으로 나눠 적는다. 한 칸에 부호로 넣으면
   엑셀에서 「매출만 더하기」를 하려고 또 한 벌 손을 봐야 한다.
   회계 시트도 두 칸으로 적혀 있다. */

import type { Sheet, Cell } from './xlsx'
import type { LedRowFull } from '../acct/ledger'
import type { ItemBrief } from './detail'
import { itemOf, bizOf } from './detail'
import { rowMonth, MONTHS, type Total } from './total'
import { TERM_LABEL, type TaxBook, type Term } from './tax'
import type { WhPerson } from './withholding'

type BankName = (id?: string) => string

const LED_HEAD = [
  '날짜',
  '귀속월',
  '사업',
  '세부항목',
  '거래처',
  '사용내역',
  '결제방법',
  '통장',
  '입금',
  '출금',
]
const LED_WIDTH = [11, 7, 14, 24, 18, 34, 12, 14, 13, 13]

function ledRow(r: LedRowFull, bankName: BankName): Cell[] {
  const a = Number(r.amt) || 0
  return [
    String(r.on ?? ''),
    rowMonth(r) || '',
    bizOf(r),
    itemOf(r),
    String(r.party ?? ''),
    String(r.memo ?? ''),
    String(r.way ?? ''),
    bankName(r.bank),
    r.dir === 'in' ? a : '',
    r.dir === 'out' ? a : '',
  ]
}

/** 거래 시트 한 장. 맨 밑에 합계 줄을 깐다 — 엑셀을 열자마자
 *  보낸 숫자와 받은 숫자가 같은지 확인할 수 있어야 한다. */
export function ledgerSheet(
  name: string,
  rows: LedRowFull[],
  bankName: BankName,
): Sheet {
  const inSum = rows.reduce((a, r) => a + (r.dir === 'in' ? Number(r.amt) || 0 : 0), 0)
  const outSum = rows.reduce((a, r) => a + (r.dir === 'out' ? Number(r.amt) || 0 : 0), 0)
  return {
    name,
    head: 1,
    widths: LED_WIDTH,
    rows: [
      LED_HEAD,
      ...rows.map((r) => ledRow(r, bankName)),
      ['합계', '', '', '', '', `${rows.length}건`, '', '', inSum, outSum],
    ],
  }
}

/* ── 사용내역 ── */

export function detailSheets(o: {
  title: string
  rows: LedRowFull[]
  items: ItemBrief[]
  bankName: BankName
}): Sheet[] {
  const sum = (f: (x: ItemBrief) => number) => o.items.reduce((a, x) => a + f(x), 0)
  return [
    {
      name: '세부항목',
      head: 1,
      widths: [30, 9, 14, 14, 14],
      rows: [
        ['세부항목', '건수', '입금', '출금', '수지'],
        ...o.items.map((it) => [it.item, it.n, it.inSum, it.outSum, it.net]),
        [
          '합계',
          sum((x) => x.n),
          sum((x) => x.inSum),
          sum((x) => x.outSum),
          sum((x) => x.net),
        ],
      ],
    },
    ledgerSheet('거래', o.rows, o.bankName),
  ]
}

/* ── 총괄 ── */

const monthHead = (upto: number) =>
  Array.from({ length: upto }, (_, k) => `${k + 1}월`)

export function totalSheets(t: Total, upto: number): Sheet[] {
  const n = Math.min(Math.max(upto, 1), MONTHS)
  const head: Cell[] = ['사업', '구분', '합계', ...monthHead(n)]
  const rows: Cell[][] = [head]

  for (const b of t.biz) {
    rows.push([b.biz, '입금', b.inAll, ...b.inSum.slice(0, n)])
    rows.push(['', '출금', b.outAll, ...b.outSum.slice(0, n)])
    rows.push(['', '합계', b.netAll, ...b.net.slice(0, n)])
  }
  rows.push(['전체', '합계', t.netAll, ...t.net.slice(0, n)])
  /* 월 누계는 「그 달까지 쌓인 값」이라 합계 칸이 없다. 대신 출발점을
     적는다 — 통장 이월금액 합계다. */
  rows.push(['월 누계', `${t.opening} 에서 출발`, '', ...t.running.slice(0, n)])

  const items: Cell[][] = [['사업', '묶음', '항목', '합계', ...monthHead(n)]]
  for (const b of t.biz) {
    for (const g of b.groups) {
      items.push([b.biz, g.group, '', g.netAll, ...g.net.slice(0, n)])
      for (const it of g.items) {
        items.push(['', g.group, it.item, it.netAll, ...it.net.slice(0, n)])
      }
    }
  }

  return [
    {
      name: '총괄',
      head: 1,
      widths: [16, 8, 15, ...Array.from({ length: n }, () => 13)],
      rows,
    },
    {
      name: '세부항목',
      head: 1,
      widths: [16, 26, 14, 15, ...Array.from({ length: n }, () => 13)],
      rows: items,
    },
  ]
}

/* ── 세무 자료 ── */

export interface WhMonth {
  ym: string
  people: WhPerson[]
}

export function taxSheets(o: {
  year: string
  term: Term
  book: TaxBook
  bankName: BankName
  wh: WhMonth[]
}): Sheet[] {
  const b = o.book
  const sum: Cell[][] = [
    ['마이티블레싱 세무 기초자료', ''],
    ['해', o.year],
    ['기간', TERM_LABEL[o.term]],
    ['', ''],
    ['매출 (들어온 돈)', b.salesSum],
    ['매입 (나간 돈)', b.buysSum],
    ['수지', b.salesSum - b.buysSum],
    ['', ''],
    ['증빙으로 적힌 매입', b.proofSum],
    ['증빙이 없는 매입', b.noProofSum],
    ['', ''],
    ['매출 — 결제방법별', '건수', '금액'],
    ...b.salesBy.map((g) => [g.way, g.n, g.sum]),
    ['', '', ''],
    ['매입 — 결제방법별', '건수', '금액', '증빙'],
    ...b.buysBy.map((g) => [g.way, g.n, g.sum, g.proof ? 'O' : '']),
    ['', '', ''],
    ['사업별', '입금', '출금', '수지'],
    ...b.byBiz.map((x) => [x.biz, x.inSum, x.outSum, x.net]),
    ['', '', ''],
    [
      '부가세액은 셈하지 않았습니다 — 장부에 공급가액과 세액이 나뉘어 있지 않습니다.',
      '',
    ],
    ['「증빙」은 결제방법 이름으로 가린 것입니다 (세금계산서·현금영수증·카드).', ''],
  ]

  const whRows: Cell[][] = [
    ['달', '이름', '건수', '지급액', '소득세', '지방소득세', '주민등록번호', '행사'],
  ]
  for (const m of o.wh) {
    for (const p of m.people) {
      whRows.push([
        m.ym,
        p.name,
        p.n,
        p.amount,
        p.inc,
        p.loc,
        /* 주민등록번호는 ERP 에 저장하지 않는다. 칸만 비워 두고
           세무사가 채우게 한다 — 칸이 아예 없으면 서식이 안 맞는다. */
        '',
        p.evList.join(', '),
      ])
    }
  }
  const whSum = (f: (p: WhPerson) => number) =>
    o.wh.reduce((a, m) => a + m.people.reduce((x, p) => x + f(p), 0), 0)
  whRows.push([
    '합계',
    '',
    whSum((p) => p.n),
    whSum((p) => p.amount),
    whSum((p) => p.inc),
    whSum((p) => p.loc),
    '',
    '',
  ])

  return [
    { name: '요약', head: 1, widths: [46, 12, 15, 9], rows: sum },
    ledgerSheet('매출', b.sales, o.bankName),
    ledgerSheet('매입', b.buys, o.bankName),
    {
      name: '사례비',
      head: 1,
      widths: [10, 12, 8, 14, 13, 13, 18, 40],
      rows: whRows,
    },
  ]
}

/** 파일 이름. 공백과 슬래시는 내려받기에서 말썽이라 걷는다. */
export function fileName(...parts: (string | number)[]): string {
  return parts
    .map((p) => String(p).replace(/[\s/\\:*?"<>|]+/g, '').trim())
    .filter(Boolean)
    .join('_')
}
