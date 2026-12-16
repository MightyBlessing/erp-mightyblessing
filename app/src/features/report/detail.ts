/* ─── 사업별 사용내역 ───
   회계 시트의 「가. 운영비」~「라. 사업비」 탭을 그대로 옮긴 것이다.

   총괄은 사업이 한 해에 얼마였는지까지만 말해 준다. 「가. 운영비
   2,046,417원」이 무엇에 쓴 돈이었는지는 시트를 따로 열어야 알 수
   있었고, 그래서 숫자를 확인할 일이 생길 때마다 시트로 돌아가게 된다.
   시트를 그만 쓰려면 이 자리가 있어야 한다.

   거르는 기준은 총괄과 같아야 한다 — 달은 거래한 날이 아니라 귀속
   월로 묶고, 통장 이동은 빼고 센다. 한 군데라도 다르면 총괄에서 눌러
   들어온 사람이 다른 합계를 보게 되고, 그러면 두 숫자를 다 못 믿는다.
   그 까닭은 report/total.ts 머리에 적어 두었다. */

import { num } from '../settle/compute'
import { rowMonth, splitItem, NO_ITEM } from './total'
import type { LedRowFull } from '../acct/ledger'

export { NO_ITEM }

/** 사업 이름이 비어 있는 줄을 모아 두는 이름. 총괄과 같은 글자를 쓴다. */
export const NO_BIZ = '(사업 없음)'

export interface DetailFilter {
  biz?: string
  /** 세부항목. 행사 코드(「260523_WELOVE화해」)를 주면 그 밑의 항목을
   *  모두 포함한다 — 총괄에서 행사 묶음을 누르고 들어오는 길이다. */
  item?: string
  /** 귀속 월 1~12. 비어 있으면 한 해 전부. */
  month?: number
  /** 거래처·사용내역·세부항목·비고에서 찾는 말 */
  q?: string
}

/** 세부항목 하나의 요약. 시트 탭 맨 위의 소계에 해당한다. */
export interface ItemBrief {
  item: string
  n: number
  inSum: number
  outSum: number
  net: number
}

export interface DetailResult {
  /** 조건에 맞는 거래. 날짜 오름차순 — 시트와 같은 차례다. */
  rows: LedRowFull[]
  /** 세부항목 색인. 세부항목을 고른 뒤에도 줄어들지 않는다 —
   *  줄어들면 고른 항목 하나만 남아서 다른 항목으로 못 넘어간다. */
  items: ItemBrief[]
  inSum: number
  outSum: number
  net: number
  n: number
}

export const bizOf = (r: LedRowFull) => String(r.biz ?? '').trim() || NO_BIZ
export const itemOf = (r: LedRowFull) => String(r.item ?? '').trim() || NO_ITEM

/** 고른 세부항목에 이 줄이 드는가. 행사 코드면 그 밑의 항목까지 든다. */
export function matchItem(rowItem: string | undefined, want: string): boolean {
  const it = String(rowItem ?? '').trim() || NO_ITEM
  if (it === want) return true
  return splitItem(it)?.[0] === want
}

/** 장부에 실제로 적힌 사업들. 목록에 있는 차례가 먼저고, 목록에 없는
 *  사업이 장부에 있으면 뒤에 붙인다 — 숫자를 조용히 빠뜨리는 것보다
 *  낫다. 총괄의 순서 규칙과 같다. */
export function bizNames(rows: Iterable<LedRowFull>, bizList: string[]): string[] {
  const out = [...bizList]
  for (const r of rows) {
    if (r.dir === 'move') continue
    const b = bizOf(r)
    if (!out.includes(b)) out.push(b)
  }
  return out
}

function hit(r: LedRowFull, q: string): boolean {
  const s = [r.party, r.memo, r.item, r.note, r.way]
    .map((x) => String(x ?? ''))
    .join(' ')
    .toLowerCase()
  return s.includes(q)
}

/** 조건에 맞는 줄. 날짜 오름차순, 같은 날이면 먼저 적힌 것이 위로 —
 *  시트가 순번대로 늘어선 것과 같은 차례다. 장부 화면은 최근 것이
 *  위지만, 여기서는 시트와 나란히 놓고 보는 일이 더 많다. */
export function detailRows(rows: Iterable<LedRowFull>, f: DetailFilter): LedRowFull[] {
  const q = String(f.q ?? '').trim().toLowerCase()
  const out: LedRowFull[] = []
  for (const r of rows) {
    /* 통장 이동은 수입도 지출도 아니다. 총괄이 빼고 세므로 여기서도 뺀다. */
    if (r.dir === 'move') continue
    if (f.biz && bizOf(r) !== f.biz) continue
    if (f.month && rowMonth(r) !== f.month) continue
    if (f.item && !matchItem(r.item, f.item)) continue
    if (q && !hit(r, q)) continue
    out.push(r)
  }
  return out.sort(
    (a, b) =>
      String(a.on ?? '').localeCompare(String(b.on ?? '')) ||
      String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')) ||
      String(a.id ?? '').localeCompare(String(b.id ?? '')),
  )
}

export function sumRows(rows: Iterable<LedRowFull>): {
  inSum: number
  outSum: number
  net: number
  n: number
} {
  let inSum = 0
  let outSum = 0
  let n = 0
  for (const r of rows) {
    if (r.dir === 'move') continue
    n++
    const a = num(r.amt, 0)
    if (r.dir === 'in') inSum += a
    else outSum += a
  }
  return { inSum, outSum, net: inSum - outSum, n }
}

/** 세부항목별 요약. 이름순, 「(세부항목 없음)」은 맨 밑.
 *  총괄의 세부항목 차례와 같게 둔다 — 두 화면에서 같은 줄을 찾는 데
 *  눈이 두 번 헤매면 안 된다. */
export function itemBriefs(rows: Iterable<LedRowFull>): ItemBrief[] {
  const acc = new Map<string, { n: number; i: number; o: number }>()
  for (const r of rows) {
    if (r.dir === 'move') continue
    const k = itemOf(r)
    let v = acc.get(k)
    if (!v) {
      v = { n: 0, i: 0, o: 0 }
      acc.set(k, v)
    }
    v.n++
    const a = num(r.amt, 0)
    if (r.dir === 'in') v.i += a
    else v.o += a
  }
  return [...acc.keys()]
    .sort((a, b) =>
      a === NO_ITEM ? 1 : b === NO_ITEM ? -1 : a.localeCompare(b, 'ko'),
    )
    .map((item) => {
      const v = acc.get(item)!
      return { item, n: v.n, inSum: v.i, outSum: v.o, net: v.i - v.o }
    })
}

export function detailOf(rows: Iterable<LedRowFull>, f: DetailFilter): DetailResult {
  /* 세부항목만 뺀 조건으로 한 번 거른다. 색인은 이걸로 만들고,
     표는 여기서 세부항목을 한 번 더 걸러 만든다. */
  const base = detailRows(rows, { ...f, item: undefined })
  const list = f.item ? base.filter((r) => matchItem(r.item, f.item!)) : base
  return { rows: list, items: itemBriefs(base), ...sumRows(list) }
}

/** 거래를 넣을 때 추천할 세부항목들. 많이 쓴 것이 앞에 온다.
 *
 *  「세부 항목을 선택할 수 있어야 함」 — 2026-12-13 회의. 빈 칸에
 *  그냥 치게 두면 「세금공과금」과 「세금 공과금」이 다른 항목이 되고,
 *  보고서에서 두 줄로 갈라진다. 고르는 자리는 아니고 치면서 보이는
 *  추천이다 — 새 항목은 그냥 쳐서 만들 수 있어야 한다.
 *
 *  사업을 고르면 그 사업에서 쓰던 것만 보여 준다. 운영비 칸에
 *  행사 항목까지 섞어 놓으면 고르는 게 더 느리다. */
export function itemNames(rows: Iterable<LedRowFull>, biz?: string): string[] {
  const n = new Map<string, number>()
  const want = String(biz ?? '').trim()
  for (const r of rows) {
    if (r.dir === 'move') continue
    if (want && bizOf(r) !== want) continue
    const it = String(r.item ?? '').trim()
    if (!it) continue
    n.set(it, (n.get(it) ?? 0) + 1)
  }
  return [...n.keys()].sort(
    (a, b) => n.get(b)! - n.get(a)! || a.localeCompare(b, 'ko'),
  )
}

/** 장부에 값이 있는 달들, 1~12 중에서. 귀속 월 기준이다. */
export function monthsOf(rows: Iterable<LedRowFull>): number[] {
  const s = new Set<number>()
  for (const r of rows) {
    if (r.dir === 'move') continue
    const m = rowMonth(r)
    if (m >= 1 && m <= 12) s.add(m)
  }
  return [...s].sort((a, b) => a - b)
}
