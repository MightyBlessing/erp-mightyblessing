/* ─── 지급 ───
   승인 → 지급 예정 → 지급 완료.
   「언제 주기로 했나」와 「언제 실제로 나갔나」는 다른 날짜다. 둘을 하나로
   합쳐 두면 예정일이 밀렸는지 알 수가 없고, 받을 사람도 물어볼 데가 없다.
   예정을 안 잡고 바로 지급해도 된다 — 급한 건까지 두 번 누르게 할 일은 아니다.

   erp.html 의 payState / schedOn / payLate / paidOn 을 그대로 옮겼다.
   날짜 하나가 어긋나면 원천세 신고가 한 달 밀린다. */

import { docStatus, type Doc } from '../docs/doc'
import { expTotal, METHODS } from '../docs/preview'
import { today } from '../format'

export type PayState = 'pending' | 'sched' | 'paid'

export const PAY_LABEL: Record<PayState, string> = {
  pending: '지급대기',
  sched: '지급예정',
  paid: '지급완료',
}

export interface Pay {
  state?: string
  /** 실제로 통장에서 나간 날 */
  on?: string
  /** 단추를 누른 시각 */
  at?: string
  by?: string
  memo?: string
  schedOn?: string
  amount?: number
}

export function payOf(d: Doc): Pay {
  return (d.pay as Pay | undefined) ?? {}
}

export function payState(d: Doc): PayState {
  const p = payOf(d)
  if (p.state === 'paid') return 'paid'
  if (p.schedOn) return 'sched'
  return 'pending'
}

export function schedOn(d: Doc): string {
  return String(payOf(d).schedOn ?? '').slice(0, 10)
}

/** 예정일이 지났는데 아직 안 나갔으면 늦은 것이다. */
export function payLate(d: Doc, now = today()): boolean {
  const so = schedOn(d)
  return Boolean(so && payState(d) === 'sched' && so < now)
}

/** 돈이 실제로 움직인 날. 원천세·지급명세서는 이 날짜로 끊는다.
 *  at(처리한 시각)은 「언제 버튼을 눌렀나」일 뿐이라 월말·월초에 어긋난다.
 *  예전 건에는 on 이 없으니 그때는 at 을 쓴다. */
export function paidOn(d: Doc): string {
  const p = payOf(d)
  return p.on ? String(p.on).slice(0, 10) : String(p.at ?? '').slice(0, 10)
}

/** 목록에서 기준이 되는 날짜. 나간 건 나간 날, 아직인 건 주기로 한 날. */
export function payKey(d: Doc): string {
  return payState(d) === 'paid'
    ? paidOn(d)
    : schedOn(d) || String(d.dueDate ?? '') || String(d.date ?? '')
}

export type PayTab = 'pending' | 'paid' | 'all'

export function expenses(all: Doc[]): Doc[] {
  return all.filter((d) => d.type === 'expense')
}

/** 승인이 끝난 지출결의서만 모은다. 결재 중인 건 아직 돈이 아니다. */
export function acctList(all: Doc[], tab: PayTab): Doc[] {
  let L = expenses(all).filter((d) => docStatus(d) === 'approved')
  if (tab === 'pending') L = L.filter((d) => payState(d) !== 'paid')
  if (tab === 'paid') L = L.filter((d) => payState(d) === 'paid')
  return [...L].sort((a, b) => payKey(b).localeCompare(payKey(a)))
}

export type GroupBy = 'event' | 'account' | 'method'

export const GROUP_LABEL: Record<GroupBy, string> = {
  event: '행사 / 사업',
  account: '계정과목',
  method: '지급 수단',
}

export function groupKey(d: Doc, by: GroupBy, evName: (id: string) => string): string {
  if (by === 'account') return String(d.account ?? '') || '기타'
  if (by === 'method') return METHODS[String(d.method ?? '')] ?? '기타'
  const n = d.eventId ? evName(String(d.eventId)) : ''
  return n || '행사 미지정'
}

export function sumDocs(L: Doc[]): number {
  return L.reduce((a, d) => a + expTotal(d), 0)
}

/** 영수증·이체확인증. 옛 앱에서 붙인 것이 문서 안에 그대로 들어 있다. */
export function evFiles(d: Doc): unknown[] {
  return (d.files as unknown[] | undefined) ?? []
}

/** 지급 처리 한 건이 문서에 남기는 모양.
 *  잡아뒀던 예정일은 지우지 않는다 — 「언제 주기로 했고 언제 줬나」를
 *  나중에 비교하려면 둘 다 남아 있어야 한다. */
export function paidPatch(d: Doc, on: string, by: string, memo: string): Pay {
  const keep = payOf(d).schedOn ?? ''
  const p: Pay = {
    state: 'paid',
    on,
    at: new Date().toISOString(),
    by,
    memo,
    amount: expTotal(d),
  }
  if (keep) p.schedOn = keep
  return p
}
