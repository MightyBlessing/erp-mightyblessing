/* ─── 행사 회계 세부내역 붙여넣기 ───
   「행사에 회계 넣을라면 업로드 해야 되지 않을까? 아니면 붙여넣기를
    하든 지금 이건 하나하나 다 넣어야 됨」 — 2026-12-14.

   맞다. 줄 넣기는 한 줄에 여섯 칸을 손으로 치는 자리다. 행사 하나에
   스무 줄이면 백이십 번을 친다. 시트에서 긁어 붙이면 끝나야 한다.

   파일 업로드가 아니라 붙여넣기로 한 까닭: xlsx 를 읽으려면 파일을
   풀고 시트를 고르고 칸을 맞춰야 하는데, 구글 시트에서 끌어 복사하면
   탭으로 나뉜 글자가 그대로 온다. 가져오기 탭도 같은 방식이다.

   다시 붙여넣어도 두 번 들어가면 안 된다 — 틀린 걸 고쳐서 다시
   붙여넣는 일이 반드시 생긴다. 그래서 줄의 내용 자체로 이름표를
   만든다. 같은 날 · 같은 항목 · 같은 금액이면 같은 줄로 보고
   덮어쓴다. */

import { money, ymd } from '../acct/import'
import type { Won } from '../../types/db'

export interface PasteRow {
  /** 붙여넣은 글에서 몇 번째 줄이었나 (머리글 뺀 1부터) */
  line: number
  on: string
  dir: 'in' | 'out'
  item: string
  party: string
  memo: string
  way: string
  amt: Won
  /** 못 읽었으면 그 까닭. 있으면 안 넣는다. */
  why?: string
  /** 같은 줄이면 같은 이름표. 다시 붙여넣으면 덮어쓴다. */
  key: string
}

export interface PasteResult {
  rows: PasteRow[]
  ok: number
  bad: number
  warn: string[]
}

const ORDER = ['on', 'item', 'party', 'memo', 'dir', 'amt', 'way'] as const
type Key = (typeof ORDER)[number]

const HEAD: Record<Key, string[]> = {
  on: ['날짜', '일자'],
  item: ['세부항목', '항목', '구분'],
  party: ['거래처', '업체'],
  memo: ['사용내역', '내역', '적요', '비고'],
  dir: ['입/출금', '입출금', '수입지출', '수입/지출'],
  amt: ['금액(원)', '금액'],
  way: ['결제방법', '결제수단'],
}

const tidy = (s: string) => s.replace(/\s+/g, '').trim()

/** 탭이 있으면 탭으로, 없으면 쉼표로 나눈다. 시트에서 끌면 탭이다. */
function cells(line: string): string[] {
  return (line.includes('\t') ? line.split('\t') : line.split(',')).map((c) =>
    c.replace(/^"|"$/g, '').trim(),
  )
}

function headerMap(c: string[]): Partial<Record<Key, number>> | null {
  const t = c.map(tidy)
  /* 날짜와 금액이 둘 다 있어야 머리글로 본다. 하나만 맞으면
     그냥 그런 글자가 든 거래 줄일 수 있다. */
  const hasOn = t.some((x) => HEAD.on.some((h) => tidy(h) === x))
  const hasAmt = t.some((x) => HEAD.amt.some((h) => tidy(h) === x))
  if (!hasOn || !hasAmt) return null
  const m: Partial<Record<Key, number>> = {}
  for (const k of ORDER) {
    const i = t.findIndex((x) => HEAD[k].some((h) => tidy(h) === x))
    if (i >= 0) m[k] = i
  }
  return m
}

/** 「입금」·「수입」·「+」 는 들어온 돈. 나머지는 나간 돈으로 본다. */
export function dirOf(s: string): 'in' | 'out' {
  const t = tidy(s)
  if (!t) return 'out'
  if (/입금|수입|매출|받음|\+/.test(t)) return 'in'
  return 'out'
}

/* 줄 내용으로 만드는 짧은 이름표 (FNV-1a). 같은 줄이면 같은 값이다.
   순서가 아니라 내용으로 잡아야, 중간에 한 줄을 끼워 넣고 다시
   붙여넣어도 나머지가 밀려서 새 줄로 들어가지 않는다. */
export function rowKey(parts: (string | number)[]): string {
  let h = 0x811c9dc5
  const s = parts.map((p) => String(p ?? '')).join('\u0001')
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(36)
}

export function parseEvPaste(text: string): PasteResult {
  const warn: string[] = []
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim() && !/^[\t,\s]+$/.test(l))
  if (!lines.length) return { rows: [], ok: 0, bad: 0, warn }

  let map = headerMap(cells(lines[0]))
  let body = lines
  if (map) body = lines.slice(1)
  else {
    map = Object.fromEntries(ORDER.map((k, i) => [k, i]))
    warn.push(
      '머리글을 못 찾아 「날짜 · 항목 · 거래처 · 사용내역 · 입출금 · 금액」 차례로 읽었습니다.',
    )
  }
  const at = (c: string[], k: Key) => (c[map![k] ?? -1] ?? '').trim()

  const rows: PasteRow[] = body.map((l, i) => {
    const c = cells(l)
    const on = ymd(at(c, 'on'))
    const amt = money(at(c, 'amt'))
    const item = at(c, 'item')
    const dir = dirOf(at(c, 'dir'))
    const party = at(c, 'party')
    const memo = at(c, 'memo')
    const way = at(c, 'way')

    let why = ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) why = '날짜를 못 읽었습니다'
    else if (!item) why = '세부항목이 비어 있습니다'
    else if (amt === null || !(amt > 0)) why = '금액을 못 읽었습니다'

    return {
      line: i + 1,
      on,
      dir,
      item,
      party,
      memo,
      way,
      amt: amt ?? 0,
      ...(why ? { why } : {}),
      key: rowKey([on, item, party, memo, dir, amt ?? 0]),
    }
  })

  /* 붙여넣은 글 안에서 똑같은 줄이 둘이면 뒤엣것은 앞엣것을 덮어쓴다.
     말해 주지 않으면 「스무 줄 넣었는데 열아홉 줄이네」가 된다. */
  const seen = new Set<string>()
  let same = 0
  for (const r of rows) {
    if (r.why) continue
    if (seen.has(r.key)) same++
    seen.add(r.key)
  }
  if (same) {
    warn.push(
      `붙여넣은 글 안에 똑같은 줄이 ${same}개 있습니다 — 한 줄로 들어갑니다.`,
    )
  }

  const bad = rows.filter((r) => r.why).length
  return { rows, ok: rows.length - bad, bad, warn }
}
