/* ─── 행사별 수지 ───
   장부에서 그 행사로 매달린 줄만 모아 들어온 돈과 나간 돈을 센다.
   「이 행사 남았나 밑졌나」를 보는 자리라 숫자가 틀리면 다음 행사
   예산을 잘못 잡는다. */

import { num } from '../settle/compute'
import type { Rcv, MbEvent, Won } from '../../types/db'
import type { LedRowFull } from './ledger'

export interface EvMoney {
  inn: Won
  out: Won
  /** 나간 돈 중 사례비 */
  fee: Won
  /** 사례비 말고 나간 것 */
  other: Won
  bal: Won
  rows: LedRowFull[]
  n: number
}

export function eventLedger(evId: string, ledger: Iterable<LedRowFull>): EvMoney {
  let inn = 0
  let out = 0
  let fee = 0
  const rows: LedRowFull[] = []
  for (const r of ledger) {
    if (r.ev !== evId) continue
    /* 통장 사이 이동은 행사 돈이 아니다 */
    if (r.dir === 'move') continue
    const a = num(r.amt, 0)
    if (r.dir === 'in') inn += a
    else {
      out += a
      if (r.item === '사례비') fee += a
    }
    rows.push(r)
  }
  rows.sort((a, b) => String(a.on ?? '').localeCompare(String(b.on ?? '')))
  return { inn, out, fee, other: out - fee, bal: inn - out, rows, n: rows.length }
}

export type { Rcv }

/** 받은 날짜 순으로. 적은 순서가 아니라 들어온 순서로 봐야
 *  「계약금 → 잔금」이 말이 된다. */
export function rcvList(ev: MbEvent & { rcvs?: Rcv[] }): Rcv[] {
  return [...(ev.rcvs ?? [])].sort((a, b) =>
    String(a.on ?? '').localeCompare(String(b.on ?? '')),
  )
}

export function rcvTotal(ev: MbEvent & { rcvs?: Rcv[] }): Won {
  return rcvList(ev).reduce((a, r) => a + num(r.amt, 0), 0)
}

/** 받기로 한 돈. 순익을 직접 적는 방식이면 알 수 없으니 0 으로 둔다. */
export function revPlanned(ev: (MbEvent & { mode?: string; rev?: number }) | undefined): Won {
  return ev && ev.mode === 'calc' ? num(ev.rev, 0) : 0
}

/** 미수금 = 받기로 한 돈 − 실제로 들어온 돈 */
export function rcvDue(ev: MbEvent & { mode?: string; rev?: number; rcvs?: Rcv[] }): Won {
  const plan = revPlanned(ev)
  if (!plan) return 0
  return plan - rcvTotal(ev)
}

export interface EvPlRow extends EvMoney {
  ev: MbEvent
  plan: Won
  got: Won
  due: Won
}

/** 장부에 한 줄이라도 있거나, 받기로 한 돈이 있는 행사만 보여준다. */
export function evPlRows(
  events: Iterable<MbEvent & { mode?: string; rev?: number; rcvs?: Rcv[] }>,
  ledger: LedRowFull[],
): EvPlRow[] {
  const out: EvPlRow[] = []
  for (const ev of events) {
    const g = eventLedger(ev.id, ledger)
    const plan = revPlanned(ev)
    if (g.n === 0 && plan <= 0) continue
    out.push({ ...g, ev, plan, got: rcvTotal(ev), due: rcvDue(ev) })
  }
  return out.sort((a, b) =>
    String(b.ev.on ?? '').localeCompare(String(a.ev.on ?? '')),
  )
}
