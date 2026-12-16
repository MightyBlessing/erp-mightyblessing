/* ─── 회계장부 ───
   잔액과 집계. erp.html 의 bankBal()/ledRows() 를 옮긴 것이다.
   잔액이 틀리면 통장과 장부가 안 맞고, 그건 한참 뒤에 들킨다.
   그래서 여기도 화면에서 떼어내고 테스트를 붙였다. */

import { num } from '../settle/compute'
import type { Bank, LedgerRow, Ym, Ymd } from '../../types/db'

/** 통장 이동은 수입도 지출도 아니다. 통장 사이를 오갈 뿐이다. */
export type Dir = 'in' | 'out' | 'move'

export type LedRowFull = LedgerRow & {
  dir: Dir
  createdAt?: string
  updatedAt?: string
}

/** 그 통장의 잔액. 이월금액에서 시작해 upto 까지 더한다.
 *  upto 를 안 주면 전부 더한다. */
export function bankBalance(
  bank: (Bank & { open?: number; openOn?: string }) | undefined,
  bankId: string,
  rows: Iterable<LedRowFull>,
  upto?: Ymd,
): number {
  if (!bank) return 0
  let bal = num(bank.open ?? bank.opening, 0)
  for (const r of rows) {
    const on = String(r.on ?? '')
    if (!on) continue
    if (upto && on > upto) continue
    /* 이월 시점 이전은 안 센다. 통장을 중간부터 적기 시작한
       경우라 그 전 거래는 이월금액에 이미 들어 있다. */
    if (bank.openOn && on < String(bank.openOn)) continue
    const a = num(r.amt, 0)
    if (r.dir === 'move') {
      if (r.bank === bankId) bal -= a
      if (r.to === bankId) bal += a
    } else if (r.bank === bankId) {
      bal += r.dir === 'in' ? a : -a
    }
  }
  return bal
}

export interface LedFilter {
  month?: Ym
  bank?: string
  biz?: string
  ev?: string
  /** 어떻게 줄 세울지. 없으면 새것부터. */
  sort?: LedSort
}

/* ── 보는 차례 (2026-12-14, 현빈님) ──
   「장부에 항목 보기 좋게 정리 좀 해봐… 보기가 너무 힘듦」.
   754 줄이 날짜순 한 덩어리로 쌓여 있고 사업·항목은 칸에 아예
   없었다. 차례를 고를 수 있게 하고, 고른 차례에 맞춰 머리글로
   끊어 준다 — 한 덩어리는 몇 줄이든 읽히지 않는다. */
export type LedSort = 'new' | 'old' | 'biz' | 'amt'

export const LED_SORTS: LedSort[] = ['new', 'old', 'biz', 'amt']

export const LED_SORT_LABEL: Record<LedSort, string> = {
  new: '날짜 — 새것부터',
  old: '날짜 — 오래된 것부터',
  biz: '사업 · 항목 가나다순',
  amt: '금액 큰 것부터',
}

export const NO_BIZ_LABEL = '(사업 없음)'

const txt = (v: unknown) => String(v ?? '').trim()

/** 0 사업이 적힌 줄 · 1 사업이 빈 줄 · 2 통장 이동. 큰 쪽이 밑이다. */
function bizRank(r: LedRowFull): number {
  if (r.dir === 'move') return 2
  return txt(r.biz) ? 0 : 1
}

export function sortRows(rows: LedRowFull[], s: LedSort = 'new'): LedRowFull[] {
  if (s === 'new') return sortLedger(rows)
  if (s === 'old') return sortLedger(rows).reverse()
  if (s === 'amt') {
    return [...rows].sort(
      (a, b) =>
        num(b.amt, 0) - num(a.amt, 0) ||
        txt(b.on).localeCompare(txt(a.on)),
    )
  }
  /* 사업 → 항목 → 날짜. 사업이나 항목이 빈 줄은 맨 밑으로 — 위에
     섞여 있으면 「어디 사업이지?」 하고 눈이 멈춘다.

     줄 세우는 열쇠는 머리글과 똑같아야 한다. 운영 장부의 통장 이동
     줄에는 사업이 「가. 운영비」로 적혀 있어서, biz 로만 세웠더니
     이동 줄이 운영비 사이사이에 끼어 머리글이 일곱 번 갈렸다
     (2026-12-14, 운영에서 잡음). */
  return [...rows].sort((a, b) => {
    const ar = bizRank(a)
    const br = bizRank(b)
    if (ar !== br) return ar - br
    const ab = groupOf(a, 'biz')
    const bb = groupOf(b, 'biz')
    if (ab !== bb) return ab.localeCompare(bb, 'ko')
    const ai = txt(a.item)
    const bi = txt(b.item)
    if (ai !== bi) {
      if (!ai) return 1
      if (!bi) return -1
      return ai.localeCompare(bi, 'ko')
    }
    return txt(a.on).localeCompare(txt(b.on))
  })
}

/** 이 줄이 어느 머리글 밑에 들어가는가. 빈 문자열이면 안 끊는다. */
export function groupOf(r: LedRowFull, s: LedSort = 'new'): string {
  /* 이동은 사업이 없는 게 맞다. 그래도 「(사업 없음)」 밑에 두면
     칸에는 「통장 이동」이라 적혀 있어 머리글과 어긋나 보인다. */
  if (s === 'biz') return r.dir === 'move' ? '통장 이동' : txt(r.biz) || NO_BIZ_LABEL
  if (s === 'amt') return ''
  const on = txt(r.on)
  if (on.length < 7) return '날짜 없음'
  return `${on.slice(0, 4)}년 ${Number(on.slice(5, 7))}월`
}

/** 최근 거래가 위로. 같은 날이면 나중에 넣은 것이 위로. */
export function sortLedger(rows: LedRowFull[]): LedRowFull[] {
  return [...rows].sort(
    (a, b) =>
      String(b.on ?? '').localeCompare(String(a.on ?? '')) ||
      String((b as { createdAt?: string }).createdAt ?? '').localeCompare(
        String((a as { createdAt?: string }).createdAt ?? ''),
      ),
  )
}

export function filterLedger(rows: LedRowFull[], f: LedFilter): LedRowFull[] {
  let L = sortRows(rows, f.sort ?? 'new')
  if (f.month) L = L.filter((r) => String(r.on ?? '').slice(0, 7) === f.month)
  /* 통장으로 거를 때는 이동의 '받은 통장'도 그 통장 줄이다. */
  if (f.bank) L = L.filter((r) => r.bank === f.bank || r.to === f.bank)
  if (f.biz) L = L.filter((r) => r.biz === f.biz)
  if (f.ev) L = L.filter((r) => r.ev === f.ev)
  return L
}

export interface LedSums {
  inSum: number
  outSum: number
  /** 이동 건수. 금액은 수입·지출 어느 쪽에도 안 넣는다. */
  moveN: number
}

export function sumLedger(rows: Iterable<LedRowFull>): LedSums {
  let inSum = 0
  let outSum = 0
  let moveN = 0
  for (const r of rows) {
    const a = num(r.amt, 0)
    if (r.dir === 'move') {
      moveN++
      continue
    }
    if (r.dir === 'in') inSum += a
    else outSum += a
  }
  return { inSum, outSum, moveN }
}

/** 장부에 적힌 달들. 최근 달이 먼저. */
export function ledgerMonths(rows: Iterable<LedRowFull>): Ym[] {
  const m = new Set<string>()
  for (const r of rows) {
    const on = String(r.on ?? '')
    if (on) m.add(on.slice(0, 7))
  }
  return [...m].sort().reverse()
}

/* 분류 기본값은 conf/lists.ts 한 군데에만 둔다. 여기 따로 적어 두면
   옛 앱과 글자가 어긋나고, 어긋난 줄은 고르는 칸에 안 나타난다.
   예전에 여기 적어 뒀던 값들이 실제로 옛 erp.html 과 달랐다. */
export { BIZ_DEF, PAYWAY_DEF } from '../conf/lists'
