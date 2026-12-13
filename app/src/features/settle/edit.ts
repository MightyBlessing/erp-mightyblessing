/* ─── 누가 이 정산을 고칠 수 있나 ───
   작성중인 정산은 적은 사람만 고친다.

   대표가 금액을 적고 있는 중에 다른 사람이 같은 화면을 열어 숫자를
   바꿀 수 있었다. 둘 다 저장되고, 나중 것이 이긴다 — 누가 바꿨는지도
   남지 않는다. 작성중에는 결재 기록도 없어서 되짚을 자리가 없다.

   결재에 올라간 뒤(결재중)는 막지 않는다. 회계가 보다가 틀린 걸
   고쳐야 하는 자리이고, 그때부터는 누가 언제 무엇을 바꿨는지
   변경 이력에 남는다.

   지급이 끝난 정산은 아무도 못 고친다. 돈이 이미 나갔고 신고도
   그 숫자로 들어갔다. */

export interface EditableEvent {
  status?: string
  createdBy?: string
}

export function settleEditable(
  ev: EditableEvent,
  uid: string,
  isAdmin = false,
): boolean {
  if (ev.status === 'paid') return false
  if (ev.status && ev.status !== 'draft') return true
  /* 적은 사람이 안 남아 있는 옛 행사는 막지 않는다. 막으면 아무도
     못 고치는 정산이 생긴다. */
  if (!ev.createdBy) return true
  return ev.createdBy === uid || isAdmin
}

/** 못 고치는 까닭. 고칠 수 있으면 빈 문자열. */
export function settleLockWhy(
  ev: EditableEvent,
  uid: string,
  isAdmin = false,
  drafter = '',
): string {
  if (settleEditable(ev, uid, isAdmin)) return ''
  if (ev.status === 'paid') return '지급이 끝난 정산은 고칠 수 없습니다.'
  return `작성 중인 정산은 적은 사람만 고칩니다${drafter ? ` — ${drafter} 님` : ''}.`
}
