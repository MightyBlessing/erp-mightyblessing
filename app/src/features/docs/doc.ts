/* ─── 전자결재 ───
   결재선은 한 줄씩 차례로 돈다. 지금 누구 차례인지, 누가 고칠 수
   있는지가 전부 여기서 나온다. 느슨해지면 아무나 남의 문서를
   고칠 수 있게 되므로 테스트를 붙였다. */

import type { Won } from '../../types/db'

export type StepState = 'pending' | 'approved' | 'rejected'
export type DocState =
  | 'draft'
  | 'submitted'
  | 'progress'
  | 'approved'
  | 'rejected'
  | 'canceled'

export interface Step {
  uid: string
  /** 결재 종류 표시용 — 검토·승인 등 */
  role?: string
  state: StepState
  at?: string
  memo?: string
}

export interface Doc {
  id: string
  type: string
  form?: string
  title?: string
  no?: string
  date?: string
  status?: DocState
  steps?: Step[]
  drafter?: string
  fromSlack?: boolean
  amount?: Won
  updatedAt?: string
  createdAt?: string
  [k: string]: unknown
}

/** 문서의 지금 상태. 저장된 status 보다 결재선이 우선이다 —
 *  status 는 올릴 때 한 번 적히고 그 뒤로 안 바뀌기 때문이다. */
export function docStatus(d: Doc): DocState {
  if (d.status === 'draft' || d.status === 'canceled' || d.status === 'rejected') {
    return d.status
  }
  const st = d.steps ?? []
  if (st.some((s) => s.state === 'rejected')) return 'rejected'
  if (st.length && st.every((s) => s.state === 'approved')) return 'approved'
  if (st.some((s) => s.state === 'approved')) return 'progress'
  return 'submitted'
}

/** 결재선에서 아직 안 누른 첫 자리. 없으면 -1. */
export function currentStep(d: Doc): number {
  const st = d.steps ?? []
  for (let i = 0; i < st.length; i++) {
    if (st[i].state === 'pending') return i
  }
  return -1
}

/** 지금 이 문서가 누구 손에 있는가. */
export function docTurn(d: Doc): string | null {
  const st = docStatus(d)
  if (st !== 'submitted' && st !== 'progress') return null
  const i = currentStep(d)
  return i >= 0 ? ((d.steps ?? [])[i]?.uid ?? null) : null
}

export function isMyTurn(d: Doc, uid: string): boolean {
  const i = currentStep(d)
  const st = docStatus(d)
  return (
    i >= 0 &&
    (d.steps ?? [])[i]?.uid === uid &&
    (st === 'submitted' || st === 'progress')
  )
}

/** 슬랙에서 들어온 초안은 아직 임자가 없다. 「내 문서」에서도 보여야
 *  누군가 집어 간다. 아무 탭에도 안 뜨면 영영 묻힌다. */
export function isSlackDraft(d: Doc): boolean {
  return Boolean(d.fromSlack && !d.drafter && docStatus(d) === 'draft')
}

/** 누가 지금 이 문서를 고칠 수 있는가.
 *  작성중이면 기안자(와 관리자). 결재가 도는 중이면 「지금 차례인 사람」.
 *  앞사람 승인은 그대로 두기로 했으므로, 고친 내용은 반드시 이력에
 *  남기고 이미 승인한 사람에게 알린다. */
export function canEditNow(d: Doc, uid: string, isAdmin: boolean): boolean {
  const st = docStatus(d)
  if (st === 'draft') return d.drafter === uid || isAdmin || isSlackDraft(d)
  if (st === 'submitted' || st === 'progress') return isMyTurn(d, uid)
  return false
}

export type DocTab =
  | 'new'
  | 'mine'
  | 'todo'
  | 'progress'
  | 'approved'
  | 'rejected'
  | 'all'

export function docList(all: Doc[], tab: DocTab, uid: string): Doc[] {
  const sorted = [...all].sort((a, b) =>
    String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')),
  )
  if (tab === 'mine') {
    return sorted.filter((d) => d.drafter === uid || isSlackDraft(d))
  }
  if (tab === 'todo') return sorted.filter((d) => isMyTurn(d, uid))
  if (tab === 'progress') {
    return sorted.filter((d) => {
      const s = docStatus(d)
      return s === 'submitted' || s === 'progress'
    })
  }
  if (tab === 'approved') return sorted.filter((d) => docStatus(d) === 'approved')
  if (tab === 'rejected') return sorted.filter((d) => docStatus(d) === 'rejected')
  return sorted
}

/* ─── 문서번호 ───
   2026년까지는 제2024/2026 접두어로 나갔다. 2027년부터는 두 해를
   한 회기로 묶어 제2027/2028, 제2029/2030 … 으로 간다.
   번호는 이미 있는 문서 중 가장 큰 것 다음으로 매긴다. */
export function docNoPrefix(y: number): string {
  if (y <= 2026) return '마블 제2024/2026'
  const base = 2027 + Math.floor((y - 2027) / 2) * 2
  return `마블 제${base}/${base + 1}`
}

function pad3(n: number): string {
  return String(n).padStart(3, '0')
}

export function nextDocNo(all: Doc[], kind: string, year = new Date().getFullYear()): string {
  const pre =
    kind === 'expense'
      ? '마블 지출 ' + docNoPrefix(year).replace('마블 제', '')
      : docNoPrefix(year)
  const re = new RegExp(
    '^' + pre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-(\\d+)호$',
  )
  let mx = 0
  for (const d of all) {
    if ((d.type === 'expense') !== (kind === 'expense')) continue
    const m = re.exec(String(d.no ?? ''))
    if (m) {
      const n = parseInt(m[1], 10)
      if (n > mx) mx = n
    }
  }
  return `${pre}-${pad3(mx + 1)}호`
}

export const DOC_STATUS_LABEL: Record<DocState, string> = {
  draft: '작성중',
  submitted: '결재대기',
  progress: '승인진행중',
  approved: '승인완료',
  rejected: '반려',
  canceled: '취소',
}

/* ── 월급은 지출결의서를 타고 간다 ──
   월급 문서를 새 종류로 만들면 결재·지급·장부·증빙·슬랙이 저마다
   「지출결의서일 때만」으로 적힌 자리를 전부 새로 쳐야 한다. 하나만
   빠뜨려도 결재는 끝났는데 지급 단추가 안 보이는 문서가 생긴다.
   월급도 결재받아 돈이 나가고 장부에 꽂히는 지출결의서가 맞으므로,
   종류는 그대로 두고 form 에 표를 단다. 표는 여기 둔다 — 화면과
   종이가 이름을 물어보는 자리가 여기다. */
export const PAYROLL_FORM = 'payroll'

export const DOC_KIND_LABEL: Record<string, string> = {
  official: '공문',
  expense: '지출결의서',
  purchase: '구매품의서',
  goods: '물품구매 신청서',
  trip: '출장신청서',
  general: '일반 품의서',
}

/** 사람이 보는 문서 이름. 목록에 「지출결의서」라고만 적혀 있으면
 *  한 달치 월급과 밥값이 구분되지 않는다. */
export function docKind(d: Doc): string {
  if (d.form === PAYROLL_FORM) return '급여'
  return DOC_KIND_LABEL[d.type] ?? d.type
}
