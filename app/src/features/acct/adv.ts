/* ─── 대신결제 ───
   회사 돈이 아니라 개인 돈이 먼저 나간 것이다. 받아 가기 전까지는
   회사가 그 사람에게 빚을 지고 있는 셈이라, 갚았는지 아닌지를
   흐리지 않는 게 이 화면의 전부다. */

import { num } from '../settle/compute'
import type { Won, Ymd } from '../../types/db'

export const ADV_WAYS = ['개인카드', '현금', '개인계좌'] as const

export interface Adv {
  id: string
  on: Ymd
  amt: Won
  item?: string
  way?: string
  biz?: string
  ev?: string
  /** 올린 사람 */
  uid?: string
  /** 계정 없는 사람이면 이름만 */
  name?: string
  state?: 'open' | 'done'
  doneOn?: Ymd
  doneBank?: string
  memo?: string
}

/** 아직 못 받은 게 위로, 그 다음은 낸 날짜 오래된 순.
 *  오래 기다린 사람이 위에 있어야 잊히지 않는다. */
export function sortAdv(list: Adv[]): Adv[] {
  return [...list].sort((a, b) => {
    const sa = a.state === 'done' ? 1 : 0
    const sb = b.state === 'done' ? 1 : 0
    if (sa !== sb) return sa - sb
    if (sa === 1) {
      return String(b.doneOn ?? '').localeCompare(String(a.doneOn ?? ''))
    }
    return String(a.on ?? '').localeCompare(String(b.on ?? ''))
  })
}

export function advOpen(list: Adv[]): Adv[] {
  return sortAdv(list).filter((a) => a.state !== 'done')
}

export function advSum(list: Iterable<Adv>): Won {
  let t = 0
  for (const a of list) t += num(a.amt, 0)
  return t
}

/** 사람별로 아직 못 받은 돈. 누구에게 얼마를 갚아야 하는지. */
export function advByPerson(
  list: Adv[],
  nameOf: (uid: string) => string,
): { key: string; name: string; amt: Won; n: number }[] {
  const m = new Map<string, { key: string; name: string; amt: Won; n: number }>()
  for (const a of advOpen(list)) {
    const key = a.uid || `n:${a.name ?? ''}`
    const name = (a.uid ? nameOf(a.uid) : '') || a.name || '이름 없음'
    const cur = m.get(key) ?? { key, name, amt: 0, n: 0 }
    cur.amt += num(a.amt, 0)
    cur.n += 1
    m.set(key, cur)
  }
  return [...m.values()].sort((x, y) => y.amt - x.amt)
}
