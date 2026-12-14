/* ─── 세무 기초자료 ───
   세무사에게 보내는 꾸러미다. 지금은 반기마다 회계 시트를 손으로
   추려 보내고 있다 — 그 일을 단추 하나로 만든다.

   ── 여기서 하지 않는 것 ──
   부가세액(공급가액 ÷ 11)을 셈하지 않는다. 장부에는 받은 돈 전체만
   적혀 있고 공급가액과 세액이 나뉘어 있지 않다. 면세·영세율 건도
   섞여 있다. 그걸 10/11 로 나눠 적어 보내면 틀린 숫자를 자신 있게
   보내는 셈이 된다. 신고액은 세무사가 정한다.

   대신 세무사가 실제로 묻는 것을 셈한다 — 기간 안의 매출·매입이
   얼마고, 그중 증빙(세금계산서·현금영수증·카드)으로 남은 것이
   얼마인가. 증빙 없는 매입은 공제가 안 되니 그 액수가 먼저 눈에
   들어와야 한다.

   달은 총괄·사용내역과 같은 귀속 월로 묶는다. 세 화면이 다른 달로
   세면 어느 것도 못 믿는다. */

import { num } from '../settle/compute'
import { rowMonth } from './total'
import { bizOf } from './detail'
import type { LedRowFull } from '../acct/ledger'

export type Term = 'h1' | 'h2' | 'year'

export const TERMS: Term[] = ['h1', 'h2', 'year']

export const TERM_LABEL: Record<Term, string> = {
  h1: '1기 (1~6월)',
  h2: '2기 (7~12월)',
  year: '한 해 (1~12월)',
}

/** 부가세 신고 기한. 개인사업자 기준이다. */
export const TERM_DUE: Record<Term, string> = {
  h1: '7월 25일',
  h2: '다음 해 1월 25일',
  year: '—',
}

export function termMonths(t: Term): number[] {
  if (t === 'h1') return [1, 2, 3, 4, 5, 6]
  if (t === 'h2') return [7, 8, 9, 10, 11, 12]
  return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
}

/** 결제방법이 비어 있는 줄을 모아 두는 이름 */
export const NO_WAY = '(결제방법 없음)'

/** 매입세액 공제를 받을 수 있는 증빙인가. 결제방법 이름으로 가린다.
 *  「세훈카드」·「준철카드(신용)」처럼 사람 이름이 붙어 있어도
 *  카드는 카드다. 통장이체·현금은 증빙이 아니다.
 *
 *  이건 어림이다 — 같은 카드로 긁어도 면세 품목이면 공제가 안 된다.
 *  그래서 화면에서도 「증빙으로 적힌 것」이라고만 말한다. */
export function isProof(way: string): boolean {
  return /세금계산서|현금영수증|카드/.test(String(way ?? ''))
}

export const wayOf = (r: LedRowFull) => String(r.way ?? '').trim() || NO_WAY

export interface WayGroup {
  way: string
  n: number
  sum: number
  proof: boolean
}

export interface BizSum {
  biz: string
  inSum: number
  outSum: number
  net: number
}

export interface TaxBook {
  months: number[]
  /** 매출로 보는 줄 — 들어온 돈 */
  sales: LedRowFull[]
  /** 매입으로 보는 줄 — 나간 돈 */
  buys: LedRowFull[]
  salesBy: WayGroup[]
  buysBy: WayGroup[]
  salesSum: number
  buysSum: number
  /** 증빙으로 적힌 매입 합계. 공제 대상 「후보」다. */
  proofSum: number
  /** 증빙이 없는 매입 합계 */
  noProofSum: number
  byBiz: BizSum[]
}

function groups(rows: LedRowFull[]): WayGroup[] {
  const m = new Map<string, { n: number; sum: number }>()
  for (const r of rows) {
    const k = wayOf(r)
    const v = m.get(k) ?? { n: 0, sum: 0 }
    v.n++
    v.sum += num(r.amt, 0)
    m.set(k, v)
  }
  return [...m.entries()]
    .map(([way, v]) => ({ way, n: v.n, sum: v.sum, proof: isProof(way) }))
    .sort((a, b) => b.sum - a.sum || a.way.localeCompare(b.way, 'ko'))
}

export function taxBook(rows: Iterable<LedRowFull>, t: Term): TaxBook {
  const months = termMonths(t)
  const inTerm = new Set(months)
  const sales: LedRowFull[] = []
  const buys: LedRowFull[] = []
  const biz = new Map<string, { i: number; o: number }>()

  for (const r of rows) {
    /* 통장 이동은 매출도 매입도 아니다. 넣으면 둘 다 부풀어 오른다. */
    if (r.dir === 'move') continue
    if (!inTerm.has(rowMonth(r))) continue
    const a = num(r.amt, 0)
    const b = bizOf(r)
    const v = biz.get(b) ?? { i: 0, o: 0 }
    if (r.dir === 'in') {
      sales.push(r)
      v.i += a
    } else {
      buys.push(r)
      v.o += a
    }
    biz.set(b, v)
  }

  const sort = (L: LedRowFull[]) =>
    [...L].sort((a, b) => String(a.on ?? '').localeCompare(String(b.on ?? '')))

  const buysBy = groups(buys)
  const salesSum = sales.reduce((a, r) => a + num(r.amt, 0), 0)
  const buysSum = buys.reduce((a, r) => a + num(r.amt, 0), 0)
  const proofSum = buysBy
    .filter((g) => g.proof)
    .reduce((a, g) => a + g.sum, 0)

  return {
    months,
    sales: sort(sales),
    buys: sort(buys),
    salesBy: groups(sales),
    buysBy,
    salesSum,
    buysSum,
    proofSum,
    noProofSum: buysSum - proofSum,
    byBiz: [...biz.entries()]
      .map(([b, v]) => ({ biz: b, inSum: v.i, outSum: v.o, net: v.i - v.o }))
      .sort((a, b) => a.biz.localeCompare(b.biz, 'ko')),
  }
}

/** 장부가 적고 있는 해. 줄이 가장 많은 해를 고른다 — 한 해 자료에
 *  작년 12월 줄이 몇 개 섞여 있어도 파일 이름이 흔들리지 않는다. */
export function yearOf(rows: Iterable<LedRowFull>): string {
  const m = new Map<string, number>()
  for (const r of rows) {
    const y = String(r.on ?? '').slice(0, 4)
    if (/^\d{4}$/.test(y)) m.set(y, (m.get(y) ?? 0) + 1)
  }
  let best = ''
  let n = 0
  for (const [y, c] of m) {
    if (c > n) {
      best = y
      n = c
    }
  }
  return best || String(new Date().getFullYear())
}

/** 기간 안의 달 목록을 'YYYY-MM' 으로. 원천세는 달마다 신고하므로
 *  달을 하나씩 돌며 세야 한다 — 반기를 통째로 더해서 세금을 매기면
 *  내림이 한 번만 일어나서 실제 신고액과 어긋난다. */
export function termYms(year: string, t: Term): string[] {
  return termMonths(t).map((m) => `${year}-${String(m).padStart(2, '0')}`)
}
