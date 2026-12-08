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
  let L = sortLedger(rows)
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
