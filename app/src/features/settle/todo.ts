/* ─── 정산도 결재할 문서다 ───
   정산 결재는 events·approvals 에 있고 전자결재는 docs 에 있다.
   서로 다른 자리에 사는 바람에, 회계는 「결재할 문서」를 열어 비어
   있는 걸 보고 할 일이 없는 줄 알았다. 정작 정산 넉 건이 자기
   승인을 기다리고 있었다.

   그렇다고 정산을 docs 에 한 벌 더 만들지는 않는다. 같은 결재를
   두 군데에 적어 두면 한쪽만 승인된 상태가 생기고, 그때 어느 쪽이
   맞는지 아무도 모른다. 결재 기록은 approvals 하나로 두고,
   목록에서만 같이 보여준다. */

import { progress, type ApprovalRec, type Role } from './progress'
import { confirmListOf } from './confirm'
import type { MbEvent, Member, Person } from '../../types/db'

export interface SettleTodo {
  ev: MbEvent
  /** 지금 이 사람이 할 일 */
  what: string
}

export interface TodoInput {
  events: MbEvent[]
  approvals: ApprovalRec[]
  roles: Record<string, Role>
  people: Record<string, Person & { uid?: string }>
  members: Record<string, Member>
  uid: string
}

/** 이 사람 차례인 정산들. 대시보드와 전자결재 목록이 같은 답을 쓴다. */
export function settleTodos({
  events,
  approvals,
  roles,
  people,
  members,
  uid,
}: TodoInput): SettleTodo[] {
  const out: SettleTodo[] = []
  const role = roles[uid]
  for (const ev of events) {
    if (ev.status === 'paid' || ev.status === 'draft') continue
    const mine = approvals.filter((a) => a.eventId === ev.id)
    const cl = confirmListOf(ev, people, members, roles)
    const p = progress(ev, {
      roles,
      approvals: mine,
      confirmUids: cl.uids,
      noAcct: cl.noAcct,
      noAcctNames: cl.noAcctNames,
      skipped: cl.skipped,
    })
    /* 순서대로 본다. 한 사람이 두 가지를 들고 있는 경우는 없다 —
       회계는 팀원 확인 대상에서 빠지고 대표도 마찬가지다. */
    if (role === 'accounting' && !p.accDone && !p.okAcc.includes(uid)) {
      out.push({ ev, what: '회계 검토' })
      continue
    }
    if (p.missConf.includes(uid)) {
      out.push({ ev, what: '팀원 확인' })
      continue
    }
    if (role === 'ceo' && p.accDone && p.confirmDone && !p.ceoDone) {
      out.push({ ev, what: '대표 최종결재' })
      continue
    }
    if (role === 'accounting' && p.status === 'approved') {
      out.push({ ev, what: '지급' })
    }
  }
  return out
}

/** 아직 안 끝난 정산 전부. 「진행중」 탭에서 쓴다. */
export function settleOpen(events: MbEvent[]): MbEvent[] {
  return events.filter((ev) => ev.status !== 'paid' && ev.status !== 'draft')
}

/** 이 정산이 지금 어느 자리에 서 있나. 보는 사람이 누구든 같은 답이다.
 *
 *  목록이 「결재중」 한 단어만 띄우면 어제 올린 건과 닷새째 멈춘 건이
 *  똑같아 보인다. 멈춘 걸 알아채는 자리가 아침 알림밖에 없었다. */
export function settleStage(
  ev: MbEvent,
  inp: Omit<TodoInput, 'events' | 'uid'>,
): string {
  if (ev.status !== 'submitted') return ''
  const mine = inp.approvals.filter((a) => a.eventId === ev.id)
  const cl = confirmListOf(ev, inp.people, inp.members, inp.roles)
  const p = progress(ev, {
    roles: inp.roles,
    approvals: mine,
    confirmUids: cl.uids,
    noAcct: cl.noAcct,
    noAcctNames: cl.noAcctNames,
    skipped: cl.skipped,
  })
  if (!p.accDone) return `회계 검토 ${p.okAcc.length}/${p.accNeed}`
  if (!p.confirmDone) return `팀원 확인 ${p.okConf.length}/${p.confirmNeed}`
  if (!p.ceoDone) return '대표 최종결재'
  return '지급'
}

/** 마지막으로 움직인 지 며칠째인가. 오늘이면 0. */
export function stuckDays(ev: MbEvent, now = new Date()): number {
  const at = String(ev.updatedAt ?? ev.createdAt ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(at)) return 0
  const then = new Date(at + 'T00:00:00')
  const today = new Date(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate(),
    ).padStart(2, '0')}T00:00:00`,
  )
  const n = Math.round((today.getTime() - then.getTime()) / 86_400_000)
  return n > 0 ? n : 0
}
