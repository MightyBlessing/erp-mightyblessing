/* ─── 회계 시트 붙여넣기 ───
   「2026 마이티블레싱 회계」의 세부내역 탭을 그대로 복사해서 장부로 옮긴다.
   2026년 한 해가 768줄이다. 손으로 옮기면 다 옮기기 전에 지친다.

   시트와 장부는 세 군데에서 말이 다르다. 그 셋을 여기서 번역한다.

     1. 이월금액을 입금 한 줄로 적어 뒀다
        장부에 넣으면 통장 시작 잔액과 겹쳐서 잔액이 두 배가 된다.
        그래서 건너뛰고, 통장에 넣으라고 말해 준다.

     2. 방향을 바꿀 때 금액에 마이너스를 붙였다
        세금을 돌려받은 줄이 「출금 −○○원」으로 적혀 있다. 들어온 돈이니
        입금이 맞다.

     3. 통장 사이 이동을 두 줄로 적었다
        보낸 쪽에 「입금 −○○원」, 받은 쪽에 「입금 +○○원」. 그대로 넣으면
        수입도 그만큼 늘고 지출도 그만큼 늘어난 것처럼 보인다. 장부에는
        이동이 따로 있으니 한 줄로 합친다.

   같은 줄을 두 번 붙여넣어도 두 번 들어가면 안 된다. 틀린 걸 고쳐서
   다시 붙여넣는 일이 반드시 생기기 때문이다. 그래서 시트의 순번을
   그대로 줄의 id 로 쓴다 — 두 번째 붙여넣기는 덮어쓰기가 된다.

   ── 가져오기는 「검산」이다 (2026-12-13 회의) ──
   지급을 완료하면 ERP 가 장부에 줄을 하나 만든다. 같은 돈이 통장에도
   찍히니, 통장 시트를 그대로 붙여넣으면 같은 지출이 두 줄이 된다.
   순번이 다르니 덮어쓰기도 안 된다. 그래서 넣기 전에 「이미 장부에
   있는 줄과 겹칩니다」를 먼저 보여준다 — 평소에는 ERP 안에서 쓰고,
   통장 시트는 나중에 맞춰 보는 자리다. */

import { won } from '../format'
import type { Bank, LedgerRow } from '../../types/db'

/** 시트에서 온 줄의 id. 순번 4 번은 늘 같은 줄이다. */
export const impId = (seq: string) => 'lsh' + seq

export type ImpKind = 'add' | 'over' | 'skip' | 'err'

export interface ImpRow {
  kind: ImpKind
  /** 시트 순번. 이동은 두 개가 합쳐지므로 '4+25' 처럼 적는다. */
  seq: string
  /** 시트에서 몇 번째 줄이었는지 (머리글 뺀 1부터) */
  line: number
  /** 건너뛰거나 못 넣는 이유 */
  why?: string
  /** 넣을 줄. kind 가 add/over 일 때만 있다. */
  row?: LedgerRow
  /** 이미 장부에 있는, 같은 돈으로 보이는 줄. 있으면 기본으로 안 넣는다. */
  clash?: Clash
}

/** 겹쳐 보이는 장부 줄. 어느 줄인지 적어 줘야 사람이 판단할 수 있다. */
export interface Clash {
  id: string
  on: string
  memo: string
  /** 어디서 생긴 줄인지 — 'ev:…' 면 행사 지급, 'doc:…' 면 지출결의서 */
  src: string
  /** 날짜가 며칠 어긋났는지 */
  gap: number
}

export interface ImpResult {
  rows: ImpRow[]
  /** 줄마다는 아니고 전체에 한 번 말해 줄 것 */
  warn: string[]
  add: number
  over: number
  skip: number
  err: number
  /** add 중에서 이미 장부에 있는 줄과 겹쳐 보이는 것 */
  dup: number
}

/* ── 칸 찾기 ──
   사람이 복사한 것이라 칸 순서를 믿을 수 없다. 머리글이 있으면
   이름으로 찾고, 없으면 시트의 차례대로 본다. */

const ORDER = [
  'seq',
  'month',
  'on',
  'biz',
  'item',
  'party',
  'memo',
  'dir',
  'amt',
  'bank',
  'way',
  'adv',
  'note',
] as const
type Key = (typeof ORDER)[number]

const HEAD: Record<Key, string[]> = {
  seq: ['순번'],
  month: ['월별'],
  on: ['날짜'],
  biz: ['사업명'],
  item: ['세부항목'],
  party: ['거래처'],
  memo: ['사용내역'],
  dir: ['입/출금', '입출금'],
  amt: ['금액(원)', '금액'],
  bank: ['계좌', '통장'],
  way: ['결제방법'],
  adv: ['대신결제'],
  note: ['비고'],
}

const tidy = (s: string) => s.replace(/\s+/g, '').trim()

function headerMap(cells: string[]): Partial<Record<Key, number>> | null {
  const t = cells.map(tidy)
  if (!t.some((c) => HEAD.dir.includes(c))) return null
  const m: Partial<Record<Key, number>> = {}
  for (const k of ORDER) {
    const i = t.findIndex((c) => HEAD[k].some((h) => tidy(h) === c))
    if (i >= 0) m[k] = i
  }
  return m
}

/* ── 값 읽기 ── */

const pad = (s: string) => (s.length < 2 ? '0' + s : s)

/** '2026년 01월 01일' · '2026-01-01' · '2026. 1. 1' · 엑셀 일련번호. */
export function ymd(s: string): string {
  const t = s.trim()
  const m = /^(\d{4})\D+(\d{1,2})\D+(\d{1,2})\D*$/.exec(t)
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`
  if (/^\d+(\.\d+)?$/.test(t)) {
    /* 엑셀은 날짜를 1899-12-30 부터 센 날수로 들고 있다.
       xlsx 를 거쳐 오면 글자가 아니라 이 숫자로 온다. */
    const n = Math.floor(Number(t))
    if (n > 20000 && n < 80000) {
      return new Date(Date.UTC(1899, 11, 30) + n * 86400000)
        .toISOString()
        .slice(0, 10)
    }
  }
  return ''
}

/** '7월' · '7' · '7.0' → 7. 못 읽으면 0.
 *  시트의 「월별」 칸은 xlsx 를 거치면 '7.0' 으로 온다. */
export function monthNo(s: string): number {
  const m = /^\s*(\d{1,2})(\.0+)?\s*월?\s*$/.exec(s)
  if (!m) return 0
  const n = Number(m[1])
  return n >= 1 && n <= 12 ? n : 0
}

/** '1,980,940' · '-5000000' · '20,000원' → 숫자. 못 읽으면 null. */
export function money(s: string): number | null {
  const t = s.replace(/[,\s₩원]/g, '')
  if (!t || !/^[+-]?\d+(\.\d+)?$/.test(t)) return null
  return Math.round(Number(t))
}

/* ── 한 줄을 읽은 결과 ── */

interface Raw {
  line: number
  seq: string
  on: string
  biz: string
  item: string
  party: string
  memo: string
  dir: string
  amt: number
  bank: string
  way: string
  adv: string
  note: string
  /** 귀속 월 (1~12). 시트의 「월별」 칸. 못 읽으면 0. */
  ym: number
  /** 들어오고 나간 방향까지 더한 금액. 이동 짝을 맞출 때 쓴다. */
  signed: number
  err?: string
}

function cut(text: string): string[][] {
  return text
    .split(/\r?\n/)
    .map((l) => l.split('\t'))
    .filter((c) => c.some((x) => x.trim() !== ''))
}

/** 월별 칸이 비었을 때 쓸 값. 날짜의 달로 본다. */
const monthOf = (on: string) => Number(on.slice(5, 7)) || 0

/** 「통장이동1」처럼 이동이라고 적힌 줄인가. */
const isMove = (memo: string) => /^통장\s*이동/.test(memo.trim())

/** 이월금액 줄인가. 장부가 아니라 통장에 들어갈 값이다. */
const isOpening = (r: Raw) => /이월/.test(r.memo) || /이월/.test(r.note)

/** 날짜 차이를 날수로. 못 읽으면 아주 큰 수. */
function dayGap(a: string, b: string): number {
  const x = Date.parse(a + 'T00:00:00Z')
  const y = Date.parse(b + 'T00:00:00Z')
  if (Number.isNaN(x) || Number.isNaN(y)) return 1e9
  return Math.abs(x - y) / 86400000
}

/** 통장에 찍힌 날과 ERP 가 적은 날이 하루이틀 어긋나는 일은 흔하다.
 *  너무 좁게 잡으면 겹친 걸 못 잡고, 너무 넓게 잡으면 매달 내는
 *  같은 금액이 전부 겹친 것처럼 보인다. 사흘로 둔다. */
const GAP = 3

/** 같은 돈으로 보이는 장부 줄 찾기.
 *  시트에서 들어온 줄(src 가 'sheet:')끼리는 순번으로 이미 가려지니
 *  여기서는 ERP 가 만든 줄만 본다. */
function clashIndex(ledger: readonly LedgerRow[]): Map<string, LedgerRow[]> {
  const m = new Map<string, LedgerRow[]>()
  for (const r of ledger) {
    if (r.dir === 'move') continue
    if (String(r.src ?? '').startsWith('sheet:')) continue
    const k = `${r.bank}|${r.dir}|${Math.abs(Number(r.amt) || 0)}`
    const g = m.get(k)
    if (g) g.push(r)
    else m.set(k, [r])
  }
  return m
}

function findClash(row: LedgerRow, idx: Map<string, LedgerRow[]>): Clash | undefined {
  const g = idx.get(`${row.bank}|${row.dir}|${Math.abs(Number(row.amt) || 0)}`)
  if (!g) return undefined
  let best: LedgerRow | undefined
  let bestGap = Infinity
  for (const r of g) {
    if (r.id === row.id) continue
    const gap = dayGap(String(r.on ?? ''), String(row.on ?? ''))
    if (gap <= GAP && gap < bestGap) {
      best = r
      bestGap = gap
    }
  }
  if (!best) return undefined
  return {
    id: best.id,
    on: String(best.on ?? ''),
    memo: String(best.memo ?? best.item ?? ''),
    src: String(best.src ?? ''),
    gap: bestGap,
  }
}

/* ── 반대 방향 겹침 (2026-12-14) ──
   가져오기는 「시트 줄이 장부에 이미 있나」를 본다. 그 반대도 있다 —
   시트를 먼저 가져와 장부에 줄이 생긴 뒤에 행사에서 「장부에 넣기」를
   누르면, 같은 돈이 두 줄이 된다. 가져오기 쪽만 막혀 있으니 이쪽은
   그냥 들어갔다. 넣기 전에 같은 돈이 이미 있는지 보여준다.

   통장은 안 따진다. 시트 줄이 어느 통장으로 적혔는지와 지금 고르려는
   통장이 다를 수 있는데, 그래도 같은 돈이면 사람이 봐야 한다. */
export function sameMoney(
  ledger: Iterable<LedgerRow>,
  want: { on: string; dir: string; amt: number },
  skipSrc = '',
): Clash[] {
  const out: Clash[] = []
  const amt = Math.abs(Number(want.amt) || 0)
  if (!amt) return out
  /* 지급일이 안 적힌 지난 정산이 있다. 날짜를 모르면 금액만으로
     찾는다 — 아예 안 보여주는 것보다 낫다. gap 을 -1 로 두어
     「날짜는 못 맞춰 봤다」를 부르는 쪽에서 알 수 있게 한다. */
  const noDate = !/^\d{4}-\d{2}-\d{2}$/.test(String(want.on ?? ''))
  for (const r of ledger) {
    if (!r) continue
    if (skipSrc && String(r.src ?? '') === skipSrc) continue
    if (r.dir !== want.dir) continue
    if (Math.abs(Number(r.amt) || 0) !== amt) continue
    const gap = noDate ? -1 : dayGap(String(r.on ?? ''), String(want.on ?? ''))
    if (gap > GAP) continue
    out.push({
      id: String((r as { id?: string }).id ?? ''),
      on: String(r.on ?? ''),
      memo: String(r.memo ?? r.item ?? ''),
      src: String(r.src ?? ''),
      gap,
    })
  }
  return out.sort((a, b) => a.gap - b.gap)
}

/** 겹친 줄이 어디서 왔는지 사람 말로. */
export function clashFrom(src: string): string {
  if (src.startsWith('ev:')) return '행사 지급'
  if (src.startsWith('rev:')) return '행사 수입'
  if (src.startsWith('evitem:')) return '행사 세부내역'
  if (src.startsWith('doc:')) return '지출결의서'
  return '손으로 넣은 줄'
}

export function parseSheet(
  text: string,
  banks: Bank[],
  existing: ReadonlySet<string>,
  ledger: readonly LedgerRow[] = [],
): ImpResult {
  const lines = cut(text)
  const warn: string[] = []
  if (!lines.length) return { rows: [], warn, add: 0, over: 0, skip: 0, err: 0, dup: 0 }

  let map = headerMap(lines[0])
  let body = lines
  if (map) body = lines.slice(1)
  else map = Object.fromEntries(ORDER.map((k, i) => [k, i]))

  const at = (c: string[], k: Key) => (c[map![k] ?? -1] ?? '').trim()

  const bankId = new Map(banks.map((b) => [tidy(b.name ?? ''), b.id]))

  /* ── 1. 줄마다 읽는다 ── */
  const raws: Raw[] = body.map((c, i) => {
    const amt = money(at(c, 'amt'))
    const dir = at(c, 'dir')
    const r: Raw = {
      line: i + 1,
      seq: at(c, 'seq').replace(/\.0+$/, ''),
      on: ymd(at(c, 'on')),
      biz: at(c, 'biz'),
      item: at(c, 'item'),
      party: at(c, 'party'),
      memo: at(c, 'memo'),
      dir,
      amt: amt ?? 0,
      bank: at(c, 'bank'),
      way: at(c, 'way'),
      adv: at(c, 'adv'),
      note: at(c, 'note'),
      ym: monthNo(at(c, 'month')),
      signed: (dir === '출금' ? -1 : 1) * (amt ?? 0),
    }
    if (!r.seq) r.err = '순번이 비어 있습니다'
    else if (!r.on) r.err = `날짜를 못 읽었습니다: ${at(c, 'on') || '(비어 있음)'}`
    else if (amt === null) r.err = `금액을 못 읽었습니다: ${at(c, 'amt') || '(비어 있음)'}`
    else if (dir !== '입금' && dir !== '출금') r.err = `입/출금 칸이 이상합니다: ${dir || '(비어 있음)'}`
    else if (!bankId.has(tidy(r.bank)))
      r.err = `통장을 못 찾았습니다: ${r.bank || '(비어 있음)'}`
    return r
  })

  if (raws.some((r) => r.adv)) {
    warn.push(
      '대신결제가 적힌 줄이 있습니다. 장부 줄만 들어가고, 대신결제는 따로 넣어야 합니다.',
    )
  }

  /* ── 2. 통장 이동 짝 맞추기 ──
     같은 이름끼리 묶는다. 「통장이동1」이 두 줄, 「통장이동2」가 두 줄. */
  const moves = new Map<string, Raw[]>()
  for (const r of raws) {
    if (r.err || !isMove(r.memo)) continue
    const k = tidy(r.memo)
    const g = moves.get(k)
    if (g) g.push(r)
    else moves.set(k, [r])
  }

  const out: ImpRow[] = []
  const done = new Set<Raw>()

  for (const [k, g] of moves) {
    for (const r of g) done.add(r)
    if (g.length !== 2) {
      for (const r of g) {
        out.push({
          kind: 'err',
          seq: r.seq,
          line: r.line,
          why:
            g.length === 1
              ? `「${k}」의 짝이 없습니다. 보낸 줄과 받은 줄을 같이 붙여넣어 주세요`
              : `「${k}」이라는 줄이 ${g.length}개입니다. 둘씩 짝이 맞아야 합니다`,
        })
      }
      continue
    }
    const from = g.find((r) => r.signed < 0)
    const to = g.find((r) => r.signed > 0)
    if (!from || !to || from.signed + to.signed !== 0) {
      for (const r of g) {
        out.push({
          kind: 'err',
          seq: r.seq,
          line: r.line,
          why: `「${k}」 두 줄의 금액이 안 맞습니다 (${g[0].signed} · ${g[1].signed})`,
        })
      }
      continue
    }
    const fb = bankId.get(tidy(from.bank))!
    const tb = bankId.get(tidy(to.bank))!
    if (fb === tb) {
      for (const r of g) {
        out.push({
          kind: 'err',
          seq: r.seq,
          line: r.line,
          why: `「${k}」의 보낸 통장과 받은 통장이 같습니다`,
        })
      }
      continue
    }
    const seq = `${from.seq}+${to.seq}`
    const id = impId(from.seq)
    out.push({
      kind: existing.has(id) ? 'over' : 'add',
      seq,
      line: from.line,
      row: {
        id,
        on: from.on,
        dir: 'move',
        amt: -from.signed,
        bank: fb,
        to: tb,
        src: `sheet:${seq}`,
        ym: from.ym || monthOf(from.on),
        biz: from.biz,
        item: from.item,
        party: from.party,
        memo: from.memo,
        way: from.way,
        note: from.note,
      },
    })
  }

  /* ── 3. 나머지 줄 ── */
  for (const r of raws) {
    if (done.has(r)) continue
    if (r.err) {
      out.push({ kind: 'err', seq: r.seq, line: r.line, why: r.err })
      continue
    }
    if (isOpening(r)) {
      /* 얼마를 어느 통장에 넣어야 하는지까지 적어 준다. 「통장에 넣으세요」
         라고만 하면 시트를 다시 열어 그 줄을 찾아야 한다. */
      out.push({
        kind: 'skip',
        seq: r.seq,
        line: r.line,
        why: `이월금액입니다. 장부 말고 「${r.bank}」 통장의 시작 잔액 ${won(
          Math.abs(r.signed),
        )}으로 넣어주세요`,
      })
      continue
    }
    if (r.signed === 0) {
      out.push({ kind: 'skip', seq: r.seq, line: r.line, why: '금액이 0원입니다' })
      continue
    }
    /* 마이너스는 방향이 뒤집힌 것이다. 금액은 늘 0보다 크게 적는다. */
    const id = impId(r.seq)
    out.push({
      kind: existing.has(id) ? 'over' : 'add',
      seq: r.seq,
      line: r.line,
      row: {
        id,
        on: r.on,
        dir: r.signed > 0 ? 'in' : 'out',
        amt: Math.abs(r.signed),
        bank: bankId.get(tidy(r.bank))!,
        src: `sheet:${r.seq}`,
        ym: r.ym || monthOf(r.on),
        biz: r.biz,
        item: r.item,
        party: r.party,
        memo: r.memo,
        way: r.way,
        note: r.note,
      },
    })
  }

  /* ── 4. 이미 장부에 있는 줄과 겹치는지 ──
     덮어쓸 줄(over)은 같은 줄이 다시 온 것이라 볼 필요가 없다. */
  const idx = clashIndex(ledger)
  for (const r of out) {
    if (r.kind !== 'add' || !r.row) continue
    const c = findClash(r.row, idx)
    if (c) r.clash = c
  }

  out.sort((a, b) => a.line - b.line)
  return {
    rows: out,
    warn,
    add: out.filter((r) => r.kind === 'add').length,
    over: out.filter((r) => r.kind === 'over').length,
    skip: out.filter((r) => r.kind === 'skip').length,
    err: out.filter((r) => r.kind === 'err').length,
    dup: out.filter((r) => r.clash).length,
  }
}
