/* 결재가 한 칸 움직일 때 앱 안에서 누구에게 무엇을 알리는가.
   erp.html 의 notifyDoc 뒷부분을 그대로 옮겼다. 셈만 하고 보내지는
   않는다 — 보내는 건 화면이 한다. */

import type { Doc } from './doc'
import { docLabel } from '../slack/doc'

export type DocMove = 'submit' | 'approve' | 'reject' | 'edit' | 'cancel'

export interface DocNotif {
  to: string[] | '*'
  text: string
}

export interface NotifyCtx {
  /** 누른 사람 이름 */
  me: string
  /** 이 기관의 모든 uid */
  allUids: string[]
  accountingUids: string[]
}

/** 아직 도장을 안 찍은 사람들. 첫 사람이 다음 차례다. */
function pendingUids(d: Doc): string[] {
  return (d.steps ?? [])
    .filter((x) => x.state !== 'approved' && x.state !== 'rejected')
    .map((x) => x.uid)
}

export function docNotifs(d: Doc, move: DocMove, ctx: NotifyCtx): DocNotif[] {
  const ttl = '「' + docLabel(d) + '」'
  const pend = pendingUids(d)
  const next = pend[0]
  const drafter = String(d.drafter ?? '')
  const out: DocNotif[] = []

  if (move === 'submit') {
    if (next) out.push({ to: [next], text: '결재 차례입니다 — ' + ttl })
    /* 결재선에 없는 사람에게도 한 줄 간다. 무엇이 올라왔는지는
       기관 전체가 알아도 되는 일이고, 모르면 같은 걸 두 번 올린다. */
    const others = ctx.allUids.filter((u) => !pend.includes(u))
    if (others.length) {
      out.push({ to: others, text: ctx.me + ' 님이 ' + ttl + '을(를) 기안했습니다' })
    }
    return out
  }

  if (move === 'approve') {
    if (next) {
      out.push({ to: [next], text: '결재 차례입니다 — ' + ttl })
      out.push({ to: [drafter], text: ctx.me + ' 님이 ' + ttl + '을(를) 승인했습니다' })
      return out
    }
    out.push({ to: [drafter], text: ttl + '이(가) 최종 승인되었습니다' })
    if (d.type === 'expense' && ctx.accountingUids.length) {
      out.push({ to: ctx.accountingUids, text: ttl + ' 지급 처리를 기다립니다' })
    }
    return out
  }

  if (move === 'reject') {
    return [{ to: [drafter], text: ctx.me + ' 님이 ' + ttl + '을(를) 반려했습니다' }]
  }

  if (move === 'cancel') {
    return pend.length
      ? [{ to: pend, text: ctx.me + ' 님이 ' + ttl + ' 결재를 취소했습니다' }]
      : []
  }

  /* 결재 중 수정은 이미 도장을 찍은 사람에게 알린다 — 무엇에 찍었는지가
     달라졌기 때문이다. */
  const signed = (d.steps ?? [])
    .filter((x) => x.state === 'approved')
    .map((x) => x.uid)
  return signed.length
    ? [{ to: signed, text: ctx.me + ' 님이 ' + ttl + '을(를) 고쳤습니다' }]
    : []
}
