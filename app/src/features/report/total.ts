/* ─── 총괄표 ───
   회계 시트의 「2026년」 탭을 그대로 옮긴 것이다. 사업별로 들어온 돈과
   나간 돈을 1~12 월로 늘어놓고, 맨 아래에 월 누계를 깐다.

   묶는 기준은 날짜가 아니라 「귀속 월」(LedgerRow.ym)이다. 둘은 자주
   다르다 — 4 월 행사비를 3 월에 미리 보내고 6 월에 정산받는다. 날짜로
   묶으면 그 행사의 수지가 세 달에 흩어져서, 한 달도 맞는 달이 없다.
   시트가 월별 칸으로 묶는 이유가 그것이고, 숫자가 시트와 맞아야
   회계 담당이 ERP 를 믿는다.

   화면에서 떼어내 둔 건 잔액과 같은 이유다 — 총괄이 틀리면 한참 뒤에
   들킨다. 테스트가 붙어 있어야 한다. */

import { num } from '../settle/compute'
import type { LedRowFull } from '../acct/ledger'

/** 1 월이 0 번. 열두 칸. */
export type ByMonth = number[]

export const MONTHS = 12

const zero = (): ByMonth => Array.from({ length: MONTHS }, () => 0)

/** 그 줄이 속한 달 (1~12). ym 이 비었으면 날짜의 달로 본다. */
export function rowMonth(r: LedRowFull): number {
  const m = num(r.ym, 0)
  if (m >= 1 && m <= MONTHS) return m
  return Number(String(r.on ?? '').slice(5, 7)) || 0
}

/** 사업 하나를 세부항목으로 쪼갠 것. 시트의 「세부항목」 칸이다.
 *  사업 이름만으로는 「가. 운영비 2,046,417원」이 무엇이었는지 알 수
 *  없다 — 월세인지 세금인지 구독료인지는 세부항목에만 적혀 있다. */
export interface ItemTotal {
  item: string
  inSum: ByMonth
  outSum: ByMonth
  net: ByMonth
  inAll: number
  outAll: number
  netAll: number
}

/** 세부항목을 한 번 더 묶은 것. 시트의 「다. 예배운영」 탭이 그렇다 —
 *  행사명으로 묶고 그 밑에 매출·공연비·운영비·주최측이 달린다.
 *  장부의 세부항목은 「260424_THESENT26_매출」처럼 한 칸에 붙어
 *  들어오므로, 마지막 밑줄에서 끊어 행사와 항목으로 나눈다.
 *  밑줄이 없는 「기타회비」 같은 항목은 묶을 게 없으니 혼자 선다. */
export interface GroupTotal {
  group: string
  /** 이 묶음 밑의 항목들. 묶을 게 없으면 빈 배열이다. */
  items: ItemTotal[]
  inSum: ByMonth
  outSum: ByMonth
  net: ByMonth
  inAll: number
  outAll: number
  netAll: number
}

export interface BizTotal {
  biz: string
  inSum: ByMonth
  outSum: ByMonth
  /** 입금 − 출금 */
  net: ByMonth
  inAll: number
  outAll: number
  netAll: number
  /** 세부항목별로 쪼갠 것. 이름순. 합치면 이 사업의 수치와 같다. */
  items: ItemTotal[]
  /** 세부항목을 행사(또는 사업 단위)로 한 번 더 묶은 것. */
  groups: GroupTotal[]
}

export interface Total {
  biz: BizTotal[]
  /** 사업 전부를 합친 달별 수지 */
  net: ByMonth
  /** 통장 이월금액에서 출발해 그 달까지 쌓은 값.
   *  마지막 달의 누계가 통장 잔액 합계와 같아야 한다 — 안 맞으면
   *  장부 어딘가가 통장과 어긋난 것이다. 시트의 「월 누계」도 이것이다. */
  running: ByMonth
  /** 누계의 출발점. 통장들의 이월금액 합. */
  opening: number
  inAll: number
  outAll: number
  netAll: number
  /** 어느 사업에도 안 들어간 줄 수. 0 이 아니면 화면에서 알려준다. */
  noBiz: number
}

/** 사업 이름 순서는 불러온 목록을 따른다. 목록에 없는 사업이 장부에
 *  있으면 뒤에 붙인다 — 숫자를 조용히 빠뜨리는 것보다 낫다. */
export function totalOf(
  rows: Iterable<LedRowFull>,
  bizList: string[],
  opening = 0,
): Total {
  const order: string[] = [...bizList]
  type Pair = { i: ByMonth; o: ByMonth }
  const acc = new Map<string, Pair & { items: Map<string, Pair> }>()
  const get = (b: string) => {
    let v = acc.get(b)
    if (!v) {
      v = { i: zero(), o: zero(), items: new Map() }
      acc.set(b, v)
      if (!order.includes(b)) order.push(b)
    }
    return v
  }
  const getItem = (v: { items: Map<string, Pair> }, k: string) => {
    let w = v.items.get(k)
    if (!w) {
      w = { i: zero(), o: zero() }
      v.items.set(k, w)
    }
    return w
  }
  for (const b of order) get(b)

  let noBiz = 0
  for (const r of rows) {
    /* 통장 이동은 수입도 지출도 아니다. 두 통장을 오갔을 뿐이라
       여기 넣으면 들어온 돈과 나간 돈이 둘 다 부풀어 오른다. */
    if (r.dir === 'move') continue
    const m = rowMonth(r)
    if (m < 1 || m > MONTHS) continue
    const biz = String(r.biz ?? '').trim()
    if (!biz) noBiz++
    const v = get(biz || '(사업 없음)')
    const w = getItem(v, String(r.item ?? '').trim() || NO_ITEM)
    const a = num(r.amt, 0)
    if (r.dir === 'in') {
      v.i[m - 1] += a
      w.i[m - 1] += a
    } else {
      v.o[m - 1] += a
      w.o[m - 1] += a
    }
  }

  const biz: BizTotal[] = order.map((b) => {
    const v = acc.get(b)!
    const net = v.i.map((x, k) => x - v.o[k])
    return {
      biz: b,
      inSum: v.i,
      outSum: v.o,
      net,
      inAll: sum(v.i),
      outAll: sum(v.o),
      netAll: sum(net),
      items: itemsOf(v.items),
      groups: groupsOf(itemsOf(v.items)),
    }
  })

  const net = zero()
  for (const b of biz) for (let k = 0; k < MONTHS; k++) net[k] += b.net[k]

  const running = zero()
  let acc2 = opening
  for (let k = 0; k < MONTHS; k++) {
    acc2 += net[k]
    running[k] = acc2
  }

  return {
    biz,
    net,
    running,
    opening,
    inAll: biz.reduce((a, b) => a + b.inAll, 0),
    outAll: biz.reduce((a, b) => a + b.outAll, 0),
    netAll: sum(net),
    noBiz,
  }
}

/** 세부항목 칸이 빈 줄을 모아 두는 이름. 맨 밑으로 내린다 —
 *  이름이 있는 항목들 사이에 끼면 빠뜨린 줄로 안 보인다. */
export const NO_ITEM = '(세부항목 없음)'

/** 이름순으로 늘어놓는다. 들어온 순서는 장부를 읽어 온 순서라
 *  볼 때마다 바뀐다 — 그러면 어제 본 자리에 오늘은 다른 게 있다.
 *  시트에도 세부항목 순서는 따로 없으니 이름이 가장 덜 흔들린다. */
function itemsOf(m: Map<string, { i: ByMonth; o: ByMonth }>): ItemTotal[] {
  const names = [...m.keys()].sort((a, b) =>
    a === NO_ITEM ? 1 : b === NO_ITEM ? -1 : a.localeCompare(b, 'ko'),
  )
  return names.map((item) => {
    const v = m.get(item)!
    const net = v.i.map((x, k) => x - v.o[k])
    return {
      item,
      inSum: v.i,
      outSum: v.o,
      net,
      inAll: sum(v.i),
      outAll: sum(v.o),
      netAll: sum(net),
    }
  })
}

/** 「260424_THESENT26_매출」 → ['260424_THESENT26', '매출'].
 *  밑줄이 없으면 null — 묶을 것이 없다는 뜻이다. */
export function splitItem(item: string): [string, string] | null {
  const i = item.lastIndexOf('_')
  if (i <= 0 || i === item.length - 1) return null
  return [item.slice(0, i), item.slice(i + 1)]
}

/** 항목을 행사별로 묶는다. 묶음 순서와 그 안의 항목 순서는
 *  둘 다 이름순이다 — 행사 코드가 날짜로 시작해서 시간순으로 선다. */
function groupsOf(items: ItemTotal[]): GroupTotal[] {
  const order: string[] = []
  const acc = new Map<string, ItemTotal[]>()
  for (const it of items) {
    const sp = splitItem(it.item)
    const key = sp ? sp[0] : it.item
    if (!acc.has(key)) {
      acc.set(key, [])
      order.push(key)
    }
    /* 밑줄이 없는 항목은 그 자체가 묶음이다. 자식으로 한 번 더
       달면 「기타회비 > 기타회비」가 되어 읽는 사람이 한 번 멈춘다. */
    if (sp) acc.get(key)!.push({ ...it, item: sp[1] })
  }
  return order.map((group) => {
    const kids = acc.get(group)!
    const self = items.filter((it) => (splitItem(it.item)?.[0] ?? it.item) === group)
    const inSum = zero()
    const outSum = zero()
    for (const it of self) {
      for (let k = 0; k < MONTHS; k++) {
        inSum[k] += it.inSum[k]
        outSum[k] += it.outSum[k]
      }
    }
    const net = inSum.map((x, k) => x - outSum[k])
    return {
      group,
      items: kids,
      inSum,
      outSum,
      net,
      inAll: sum(inSum),
      outAll: sum(outSum),
      netAll: sum(net),
    }
  })
}

function sum(a: ByMonth): number {
  let n = 0
  for (const x of a) n += x
  return n
}

/** 장부에 값이 있는 마지막 달. 아무것도 없으면 0.
 *  12 월까지 빈 칸을 늘어놓으면 가로로 넘쳐서 읽기 어렵다. */
export function lastMonth(t: Total): number {
  let last = 0
  for (const b of t.biz) {
    for (let k = 0; k < MONTHS; k++) {
      if (b.inSum[k] || b.outSum[k]) last = Math.max(last, k + 1)
    }
  }
  return last
}

/* ── 해 ──
   2026 년 한 해만 있던 자료가 해를 넘기면 총괄이 두 해를 한 칸에
   더하기 시작한다. 1 월 칸에 작년 1 월과 올해 1 월이 같이 들어가는
   것이라, 눈에 띄지도 않는다. 그래서 보고서는 해를 먼저 고른다. */

/** 그 줄이 속한 해. 보통은 날짜의 해다.
 *
 *  해를 넘나드는 줄만 옮긴다 — 12 월 몫을 1 월에 이체하거나(귀속은
 *  작년), 1 월 몫을 12 월에 미리 보내는 경우다. 장부에는 귀속 「월」만
 *  있고 귀속 해는 없어서, 달 차이로 가린다. */
export function rowYear(r: LedRowFull): string {
  const on = String(r.on ?? '')
  const y = Number(on.slice(0, 4))
  if (!y) return ''
  const m = Number(on.slice(5, 7)) || 0
  const ym = num(r.ym, 0)
  if (m && ym >= 1 && ym <= MONTHS) {
    if (m <= 2 && ym >= 11) return String(y - 1)
    if (m >= 11 && ym <= 2) return String(y + 1)
  }
  return String(y)
}

/** 장부에 줄이 있는 해들. 나중 해가 먼저. */
export function ledgerYears(rows: Iterable<LedRowFull>): string[] {
  const s = new Set<string>()
  for (const r of rows) {
    const y = rowYear(r)
    if (y) s.add(y)
  }
  return [...s].sort().reverse()
}

/** 처음 열었을 때 보여줄 해. 올해에 줄이 있으면 올해, 없으면 줄이
 *  있는 가장 나중 해. 둘 다 없으면 올해.
 *
 *  「줄이 가장 많은 해」로 고르지 않는다 — 해가 바뀌고 몇 달은 작년이
 *  계속 열려서, 올해 숫자를 보려면 매번 손으로 바꿔야 한다. */
export function defaultYear(rows: Iterable<LedRowFull>): string {
  const ys = ledgerYears(rows)
  const now = String(new Date().getFullYear())
  if (ys.includes(now)) return now
  return ys[0] ?? now
}

/** 그 해의 줄만. 보고서는 전부 이걸 먼저 거치고 센다. */
export function ofYear(rows: Iterable<LedRowFull>, year: string): LedRowFull[] {
  const out: LedRowFull[] = []
  for (const r of rows) if (rowYear(r) === year) out.push(r)
  return out
}
