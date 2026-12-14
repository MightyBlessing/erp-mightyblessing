/* ─── 행사의 회계 세부내역 ───
   「정산표가 아니라 실제로는 리스트를 다 업데이트해야 되는 거 아니야,
    항목에 다 들어가야 되잖아」 — 2026-12-13 회의.

   행사 화면에 있던 것은 팀원 일급 정산표뿐이었다. 매출·공연비·운영비
   같은 회계 세부항목은 장부에만 있고, 보려면 총괄 보고서로 가야 했다.
   넣는 자리는 아예 없어서 회계 시트를 거쳐야 했다.

   장부에서 이 행사 줄만 모아 항목별로 묶는다. 묶는 길은 둘이다.

     ev    ERP 안에서 생긴 줄 (지급완료·행사에서 직접 넣은 줄)
     code  회계 시트에서 온 줄. 세부항목이 「260523_WELOVE화해_매출」
           처럼 '코드_항목' 꼴이라, 코드가 같으면 같은 행사다.

   둘 중 하나만 보면 반쪽이다 — 시트에서 온 과거 줄은 ev 가 비어 있고,
   ERP 가 만든 줄은 코드가 안 붙어 있다. */

import { num } from './compute'
import { splitItem } from '../report/total'
import type { LedRowFull } from '../acct/ledger'
import type { MbEvent, Won } from '../../types/db'

export interface EvItemGroup {
  /** 항목 이름. 코드를 뗀 뒤쪽이다. */
  item: string
  inn: Won
  out: Won
  net: Won
  rows: LedRowFull[]
}

export interface EvItems {
  rows: LedRowFull[]
  groups: EvItemGroup[]
  inn: Won
  out: Won
  net: Won
}

/** 「260424_THESENT26」 + 「매출」 → 「260424_THESENT26_매출」.
 *  코드가 없으면 항목만 적는다 — 코드 없이 밑줄만 붙이면
 *  총괄이 「_매출」이라는 빈 행사로 묶어 버린다. */
export function fullItem(code: string, item: string): string {
  const c = String(code ?? '').trim()
  const i = String(item ?? '').trim()
  return c && i ? `${c}_${i}` : i
}

/** 이 장부 줄이 이 행사 것인가. */
export function rowOfEvent(r: LedRowFull, evId: string, code: string): boolean {
  if (evId && r.ev === evId) return true
  if (!code) return false
  const s = splitItem(String(r.item ?? ''))
  return s ? s[0] === code : false
}

export function evItemsOf(
  ev: Pick<MbEvent, 'id'> & { code?: string },
  ledger: Iterable<LedRowFull>,
): EvItems {
  const code = String(ev.code ?? '').trim()
  const rows: LedRowFull[] = []
  for (const r of ledger) {
    /* 통장 사이 이동은 행사 돈이 아니다. 수입도 지출도 아니라서
       넣으면 양쪽이 같이 부푼다. */
    if (r.dir === 'move') continue
    if (rowOfEvent(r, ev.id, code)) rows.push(r)
  }
  rows.sort(
    (a, b) =>
      String(a.on ?? '').localeCompare(String(b.on ?? '')) ||
      String(a.id ?? '').localeCompare(String(b.id ?? '')),
  )

  const m = new Map<string, EvItemGroup>()
  let inn = 0
  let out = 0
  for (const r of rows) {
    const whole = String(r.item ?? '').trim()
    const s = splitItem(whole)
    const key = (s && s[0] === code ? s[1] : whole) || '항목 없음'
    let g = m.get(key)
    if (!g) {
      g = { item: key, inn: 0, out: 0, net: 0, rows: [] }
      m.set(key, g)
    }
    const a = num(r.amt, 0)
    if (r.dir === 'in') {
      g.inn += a
      inn += a
    } else {
      g.out += a
      out += a
    }
    g.rows.push(r)
  }

  const groups = [...m.values()]
    .map((g) => ({ ...g, net: g.inn - g.out }))
    /* 큰 덩어리가 위로. 「운영비 1,400만」이 「기타 3만」 밑에 깔리면
       한 번에 못 읽는다. */
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || a.item.localeCompare(b.item, 'ko'))

  return { rows, groups, inn, out, net: inn - out }
}

/** 장부의 세부항목에 쓰인 행사 코드들. 고르기 목록이 된다. */
export function itemCodes(ledger: Iterable<LedRowFull>): string[] {
  const set = new Set<string>()
  for (const r of ledger) {
    const s = splitItem(String(r.item ?? ''))
    if (s) set.add(s[0])
  }
  return [...set].sort((a, b) => b.localeCompare(a, 'ko'))
}

/* ── 장부에만 있는 행사 (2026-12-14) ──
   「행사가 쭉 다나오지가 않네, 행사를 새로 만들어야 되나 봄」.
   맞다. 행사 목록은 ERP 안에서 만든 행사만 보여준다. 지난 행사들은
   회계 시트에서 넘어온 세부항목 코드로만 장부에 남아 있어서, 목록
   어디에도 안 나온다. 그 코드들을 찾아 「행사로 만들기」를 붙여 준다. */
export interface LooseCode {
  code: string
  n: number
  inn: Won
  out: Won
  net: Won
}

/** 코드는 장부에 있는데 그 코드를 쓰는 행사가 없는 것들. 최근 코드가 앞. */
export function looseCodes(
  ledger: Iterable<LedRowFull>,
  events: Iterable<{ code?: string }>,
): LooseCode[] {
  const taken = new Set<string>()
  for (const e of events) {
    const c = String(e?.code ?? '').trim()
    if (c) taken.add(c)
  }
  const acc = new Map<string, LooseCode>()
  for (const r of ledger) {
    if (r.dir === 'move') continue
    const s = splitItem(String(r.item ?? ''))
    if (!s) continue
    const code = s[0]
    if (taken.has(code)) continue
    const v = acc.get(code) ?? { code, n: 0, inn: 0, out: 0, net: 0 }
    v.n++
    const a = num(r.amt, 0)
    if (r.dir === 'in') v.inn += a
    else v.out += a
    v.net = v.inn - v.out
    acc.set(code, v)
  }
  return [...acc.values()].sort((a, b) => b.code.localeCompare(a.code, 'ko'))
}

/** 「260523_WELOVE화해」 → 2026-05-23 과 「WELOVE화해」.
 *  앞 여섯 자리가 날짜가 아니면 날짜는 비운다 — 지어내지 않는다. */
export function codeParts(code: string): { on: string; name: string } {
  const c = String(code ?? '').trim()
  const i = c.indexOf('_')
  const head = i < 0 ? c : c.slice(0, i)
  const rest = i < 0 ? '' : c.slice(i + 1).trim()
  if (!/^\d{6}$/.test(head)) return { on: '', name: rest || c }
  const y = Number(head.slice(0, 2))
  const m = Number(head.slice(2, 4))
  const d = Number(head.slice(4, 6))
  if (m < 1 || m > 12 || d < 1 || d > 31) return { on: '', name: rest || c }
  const on = `20${String(y).padStart(2, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return { on, name: rest || c }
}

/** 행사 이름이 들어간 코드 하나. 둘 이상 걸리면 사람이 고른다. */
export function guessCode(name: string, codes: string[]): string {
  const nm = String(name ?? '').replace(/\s/g, '')
  if (nm.length < 2) return ''
  const hit = codes.filter((c) => c.replace(/\s/g, '').includes(nm))
  return hit.length === 1 ? hit[0] : ''
}
