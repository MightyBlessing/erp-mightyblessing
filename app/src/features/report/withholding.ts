/* ─── 원천세 · 지급명세서 ───
   그 달에 실제로 이체된 사례비를 사람별로 모아 세금을 낸다.
   국세청에 내는 숫자라 1원이 틀리면 안 된다.

   마블은 3.3% 를 떼지 않고 전액 보내고, 회사가 다음 달 10일에
   따로 신고한다. 그러니 여기 나오는 세금은 「받는 사람에게서 뗀 돈」이
   아니라 「회사가 내야 할 돈」이다. */

import { compute, num, INC_RATE, LOC_RATE } from '../settle/compute'
import type { MbEvent, Won, Ym } from '../../types/db'

/** 1원 단위까지 쓴다. 국세청이 신고 때 임의로 반올림하므로
 *  화면에서 손으로 고칠 수 있게 둔다. */
export function taxOf(amt: number) {
  return {
    inc: Math.floor(num(amt, 0) * INC_RATE),
    loc: Math.floor(num(amt, 0) * LOC_RATE),
  }
}

export interface WhRow {
  pid: string
  name: string
  evId: string
  evName: string
  on: string
  amount: Won
  role?: string
}

/** 그 달에 이체된 사례비를 사람별 한 줄씩 펼친다. */
export function whRows(
  events: (MbEvent & { mode?: string })[],
  ym: Ym,
  paidOnOf: (ev: MbEvent) => string,
  personName: (pid: string) => string,
): WhRow[] {
  const out: WhRow[] = []
  for (const ev of events) {
    if (ev.status !== 'paid') continue
    const on = paidOnOf(ev)
    if (String(on).slice(0, 7) !== ym) continue
    const c = compute(ev)
    ;(ev.members ?? []).forEach((m, i) => {
      /* 계산서를 끊는 사업자는 신고할 것이 없다. 여기 끼면
         지급명세서에 낼 일 없는 사람이 한 줄 들어간다. */
      if (!c.wh[i]) return
      /* 받은 돈 = 당일 일급(근무했으면) + 준비 사례비.
         일급은 등급마다 단가가 다르다(정상·부분·예외). 일수 × 정상
         단가로 세면 부분·예외로 나온 날까지 15만 원으로 쳐서, 실제로
         이체한 적 없는 돈을 국세청에 신고하게 된다. compute() 가
         등급별로 계산해 둔 c.dayPay[i] 를 그대로 쓴다. */
      const amt = num(c.dayPay[i], 0) + num(c.alloc[i], 0)
      if (amt <= 0) return
      out.push({
        pid: m.pid ?? '',
        name:
          (m.pid && personName(m.pid)) ||
          String(m.n ?? '').trim() ||
          '(이름 없음)',
        evId: ev.id,
        evName: ev.name || '(이름 없음)',
        on,
        amount: amt,
        role: m.r ?? '',
      })
    })
  }
  return out.sort((a, b) =>
    (a.on + a.evName + a.name).localeCompare(b.on + b.evName + b.name, 'ko'),
  )
}

export function whKey(r: { pid?: string; name: string }): string {
  return r.pid ? `p:${r.pid}` : `n:${r.name}`
}

export interface WhPerson {
  key: string
  pid: string
  name: string
  /** 건수 */
  n: number
  amount: Won
  evList: string[]
  incCalc: Won
  locCalc: Won
  inc: Won
  loc: Won
  /** 손으로 고쳤는가 */
  fixed: boolean
  note: string
}

/** 지급명세서 — 한 사람 한 줄.
 *  adj 는 손으로 고친 세금, note 는 메모. */
export function whPeople(
  rows: WhRow[],
  adj: Record<string, { inc?: number; loc?: number }> = {},
  note: Record<string, string> = {},
): WhPerson[] {
  const m = new Map<string, { key: string; pid: string; name: string; n: number; amount: number; evs: Set<string> }>()
  for (const r of rows) {
    const k = whKey(r)
    const cur =
      m.get(k) ?? { key: k, pid: r.pid, name: r.name, n: 0, amount: 0, evs: new Set<string>() }
    cur.n++
    cur.amount += r.amount
    cur.evs.add(r.evName)
    m.set(k, cur)
  }
  return [...m.values()]
    .map((o) => {
      /* 세금은 사람의 그 달 합계에 한 번 건다. 건마다 걸어 더하면
         내림이 여러 번 일어나 신고 금액이 조금씩 줄어든다. */
      const t = taxOf(o.amount)
      const a = adj[o.key] ?? {}
      const inc = a.inc === undefined || a.inc === null ? t.inc : num(a.inc, 0)
      const loc = a.loc === undefined || a.loc === null ? t.loc : num(a.loc, 0)
      return {
        key: o.key,
        pid: o.pid,
        name: o.name,
        n: o.n,
        amount: o.amount,
        evList: [...o.evs],
        incCalc: t.inc,
        locCalc: t.loc,
        inc,
        loc,
        fixed: inc !== t.inc || loc !== t.loc,
        note: note[o.key] ?? '',
      }
    })
    .sort((a, b) => b.amount - a.amount)
}

/** 신고 기한 — 지급한 달의 다음 달 10일 */
export function whDue(ym: Ym): string {
  const y = Number(ym.slice(0, 4))
  let m = Number(ym.slice(5, 7)) + 1
  let yy = y
  if (m > 12) {
    m = 1
    yy++
  }
  return `${yy}-${String(m).padStart(2, '0')}-10`
}
