/* ─── 누가 이 정산을 고칠 수 있나 ───
   작성중인 정산은 적은 사람만 고친다.

   대표가 금액을 적고 있는 중에 다른 사람이 같은 화면을 열어 숫자를
   바꿀 수 있었다. 둘 다 저장되고, 나중 것이 이긴다 — 누가 바꿨는지도
   남지 않는다. 작성중에는 결재 기록도 없어서 되짚을 자리가 없다.

   결재에 올라간 뒤(결재중)는 올린 사람과 회계만 고친다 (2026-12-14).
   전에는 결재중이면 누구나 고칠 수 있었다. 그래서 자기 금액을 보러
   들어온 팀원이 그 자리에서 숫자를 바꿀 수 있었다 — 확인하라고 연
   화면이 고치는 화면이기도 했던 것이다. 숫자가 이상해 보이면 고치는
   게 아니라 의견을 남기고, 올린 사람이나 회계가 고친다.

   회계를 남겨 두는 까닭은 그게 회계가 하는 일이기 때문이다. 결재중에
   틀린 걸 발견하면 돌려보내지 않고 그 자리에서 고치고, 그때부터는
   누가 언제 무엇을 바꿨는지 변경 이력에 남는다.

   지급이 끝난 정산은 아무도 못 고친다. 돈이 이미 나갔고 신고도
   그 숫자로 들어갔다. */

export interface EditableEvent {
  status?: string
  createdBy?: string
}

export interface EditWho {
  /** 관리자 */
  admin?: boolean
  /** 회계 담당자 */
  acc?: boolean
}

export function settleEditable(
  ev: EditableEvent,
  uid: string,
  who: EditWho | boolean = false,
): boolean {
  /* 셋째 자리가 isAdmin 하나이던 때가 있다. 불리언으로 부르는 자리가
     남아 있어도 그때와 같게 움직인다. */
  const w: EditWho = typeof who === 'boolean' ? { admin: who } : who
  if (ev.status === 'paid') return false

  /* 적은 사람이 안 남아 있는 옛 행사는 막지 않는다. 막으면 아무도
     못 고치는 정산이 생긴다. */
  const mine = !ev.createdBy || ev.createdBy === uid

  if (ev.status && ev.status !== 'draft') return mine || !!w.acc || !!w.admin
  return mine || !!w.admin
}

/** 못 고치는 까닭. 고칠 수 있으면 빈 문자열. */
export function settleLockWhy(
  ev: EditableEvent,
  uid: string,
  who: EditWho | boolean = false,
  drafter = '',
): string {
  if (settleEditable(ev, uid, who)) return ''
  if (ev.status === 'paid') return '지급이 끝난 정산은 고칠 수 없습니다.'
  const nm = drafter ? ` — ${drafter} 님` : ''
  if (ev.status && ev.status !== 'draft') {
    return (
      `결재에 올라간 정산은 올린 사람과 회계만 고칩니다${nm}. ` +
      '고쳐야 할 것이 보이면 의견을 남겨주세요.'
    )
  }
  return `작성 중인 정산은 적은 사람만 고칩니다${nm}.`
}
