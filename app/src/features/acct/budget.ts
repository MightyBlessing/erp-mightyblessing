/* ─── 예산 ───
   예산은 사람이 적고, 집행액은 장부에서 자동으로 센다.
   둘 중 하나만 손으로 적으면 금방 어긋나기 때문이다. */

import { num } from '../settle/compute'
import { eventLedger } from './evpl'
import type { LedRowFull } from './ledger'
import type { Won } from '../../types/db'

export interface Budget {
  id: string
  /** 연도 'YYYY' */
  y: string
  /** 사업 예산일 때 */
  biz?: string
  /** 행사 예산일 때. biz 는 비운다. */
  ev?: string
  /** '' 이면 한 해 전체, '01'~'12' 면 그 달 */
  m?: string
  amt: Won
  memo?: string
  /** 폼에서만 쓰는 값 — 사업 예산인지 행사 예산인지. 저장하지 않는다. */
  kind?: 'biz' | 'ev'
}

/** 실제로 나간 돈. 통장 사이 이동은 회사 밖으로 나간 게 아니라 안 센다. */
export function spentBiz(
  ledger: Iterable<LedRowFull>,
  biz: string,
  y: string,
  m = '',
): Won {
  let out = 0
  for (const r of ledger) {
    if (r.dir !== 'out') continue
    if (r.biz !== biz) continue
    const on = String(r.on ?? '')
    if (on.slice(0, 4) !== String(y)) continue
    if (m && on.slice(5, 7) !== m) continue
    out += num(r.amt, 0)
  }
  return out
}

export function spentOf(b: Budget, ledger: LedRowFull[]): Won {
  return b.ev
    ? eventLedger(b.ev, ledger).out
    : spentBiz(ledger, b.biz ?? '', b.y, b.m ?? '')
}

export function rateOf(b: Budget, ledger: LedRowFull[]): number {
  const a = num(b.amt, 0)
  if (a <= 0) return 0
  return spentOf(b, ledger) / a
}

export interface BudgetTotals {
  plan: Won
  used: Won
  left: Won
  rate: number
  n: number
}

export function budgetTotals(list: Budget[], ledger: LedRowFull[]): BudgetTotals {
  let plan = 0
  let used = 0
  for (const b of list) {
    plan += num(b.amt, 0)
    used += spentOf(b, ledger)
  }
  return { plan, used, left: plan - used, rate: plan > 0 ? used / plan : 0, n: list.length }
}

export function budgetYears(all: Budget[]): string[] {
  const m = new Set<string>([String(new Date().getFullYear())])
  for (const b of all) if (b.y) m.add(String(b.y))
  return [...m].sort().reverse()
}
