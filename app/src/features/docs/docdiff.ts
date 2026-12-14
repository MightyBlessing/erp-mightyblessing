/* ─── 문서도 무엇이 바뀌었는지 남긴다 ───
   정산에는 「고친 내역」이 붙었는데 전자결재 문서에는 없었다. 옛
   erp.html 은 docDiff 로 남기고 알리던 것인데, 옮겨 오면서 둘 다
   빠졌다. 지금은 결재 중에 고치면 「고쳤습니다」만 가고, 무엇이
   어떻게 바뀌었는지는 아무 데도 안 남는다.

   승인한 뒤에 금액이 바뀌어도 승인한 사람은 모른다. 지출결의서는
   돈이 그대로 나가는 종이라 더 그렇다. */

import { won } from '../format'
import { expTotal } from './preview'
import type { Doc } from './doc'

export interface DocDiffRow {
  k: string
  l: string
  from: string
  to: string
}

const DOCF: Record<string, string> = {
  subject: '제목',
  title: '제목',
  date: '기안일',
  scope: '보내는 곳',
  to: '수신',
  cc: '참조',
  signer: '서명',
  payee: '받는 사람',
  bank: '은행',
  account: '계좌',
  method: '결제 방법',
  due: '지급 희망일',
  note: '비고',
  acct: '계정과목',
  ev: '행사',
  seal: '직인',
  addr: '주소',
  email: '메일',
  tel1: '전화',
  tel2: '전화 2',
}

/** 돈이 걸린 칸. 이게 바뀌면 승인한 사람이 본 것과 달라진다. */
const DOCMONEY: Record<string, true> = {
  items: true,
  payee: true,
  bank: true,
  account: true,
  method: true,
  amount: true,
}

function show(v: unknown): string {
  if (v == null || v === '') return '비어 있음'
  if (Array.isArray(v)) return v.length + '줄'
  if (typeof v === 'object') return '내용'
  return String(v)
}

export function docDiff(before: Doc | undefined, after: Doc | undefined): DocDiffRow[] {
  const out: DocDiffRow[] = []
  if (!before || !after) return out
  for (const k of Object.keys(DOCF)) {
    const a = before[k]
    const b = after[k]
    if (a === undefined && b === undefined) continue
    if (String(a ?? '') === String(b ?? '')) continue
    out.push({ k, l: DOCF[k], from: show(a), to: show(b) })
  }
  /* 품목은 줄 수만 세면 「3줄 → 3줄」이 되어 아무것도 안 보인다.
     돈이 움직였는지가 궁금한 것이니 합계를 본다. */
  if (after.type === 'expense') {
    const ta = expTotal(before)
    const tb = expTotal(after)
    if (ta !== tb) out.push({ k: 'items', l: '금액', from: won(ta), to: won(tb) })
  }
  /* 문단은 길어서 통째로 보여줄 수 없다. 바뀌었다는 것만 알린다. */
  const pa = JSON.stringify(before.paras ?? [])
  const pb = JSON.stringify(after.paras ?? [])
  if (pa !== pb) out.push({ k: 'paras', l: '본문', from: '', to: '고쳤습니다' })
  return out
}

/** 돈에 관한 칸이 바뀌었나. 알림 문구를 가른다. */
export function docMoneyHit(rows: DocDiffRow[]): boolean {
  return rows.some((r) => DOCMONEY[r.k])
}

/** 「금액 300,000원 → 250,000원」. 알림 한 줄에 넣는다. */
export function docDiffLine(rows: DocDiffRow[]): string {
  return rows
    .slice(0, 3)
    .map((r) => (r.from ? `${r.l} ${r.from} → ${r.to}` : `${r.l} ${r.to}`))
    .join(', ')
}
