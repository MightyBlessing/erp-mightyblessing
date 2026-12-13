/* 이름과 금액은 전부 지어낸 것이다. 저장소가 공개다. */

import { describe, it, expect } from 'vitest'
import { settleTodos, settleOpen } from './todo'
import type { ApprovalRec, Role } from './progress'
import type { MbEvent, Member, Person } from '../../types/db'

const ACC_A = 'u-acc-a'
const ACC_B = 'u-acc-b'
const CEO = 'u-ceo'
const T1 = 'u-t1'

const roles: Record<string, Role> = {
  [ACC_A]: 'accounting',
  [ACC_B]: 'accounting',
  [CEO]: 'ceo',
  [T1]: 'member',
}
const people: Record<string, Person & { uid?: string }> = {
  pa: { id: 'pa', name: '회계가', uid: ACC_A },
  pb: { id: 'pb', name: '회계나', uid: ACC_B },
  pc: { id: 'pc', name: '대표', uid: CEO },
  p1: { id: 'p1', name: '팀원하나', uid: T1 },
}
const members: Record<string, Member> = {
  [ACC_A]: { uid: ACC_A },
  [ACC_B]: { uid: ACC_B },
  [CEO]: { uid: CEO },
  [T1]: { uid: T1 },
}

function ev(status = 'submitted'): MbEvent {
  return {
    id: 'ev1',
    name: '어떤 행사',
    status: status as MbEvent['status'],
    mode: 'net',
    net: 1_000_000,
    ratio: 100,
    rate: 0,
    members: [
      { n: '회계가', pid: 'pa', fix: 100_000 },
      { n: '팀원하나', pid: 'p1', fix: 100_000 },
    ],
  }
}

function todos(uid: string, approvals: ApprovalRec[], e = ev()) {
  return settleTodos({
    events: [e],
    approvals,
    roles,
    people,
    members,
    uid,
  })
}

describe('내 차례인 정산', () => {
  it('회계는 검토가 남아 있으면 들고 있다', () => {
    const r = todos(ACC_A, [])
    expect(r).toHaveLength(1)
    expect(r[0].what).toBe('회계 검토')
  })

  it('이미 누른 회계는 안 들고 있다', () => {
    const r = todos(ACC_A, [{ eventId: 'ev1', kind: 'accounting', uid: ACC_A }])
    expect(r).toEqual([])
  })

  it('팀원은 회계가 끝나야 자기 차례다 — 하지만 목록에는 바로 뜬다', () => {
    /* 확인은 회계 전에도 누를 수 있다. 자기 금액을 보는 일이라
       막을 까닭이 없다. */
    const r = todos(T1, [])
    expect(r[0].what).toBe('팀원 확인')
  })

  it('회계인 사람은 팀원 확인 대상이 아니다', () => {
    /* 정산표에 회계가 올라 있어도 팀원 확인에는 안 센다. */
    const r = todos(ACC_A, [{ eventId: 'ev1', kind: 'accounting', uid: ACC_A }])
    expect(r).toEqual([])
  })

  it('대표는 회계와 팀원이 끝나야 뜬다', () => {
    expect(todos(CEO, [])).toEqual([])
    const done: ApprovalRec[] = [
      { eventId: 'ev1', kind: 'accounting', uid: ACC_A },
      { eventId: 'ev1', kind: 'accounting', uid: ACC_B },
      { eventId: 'ev1', kind: 'confirm', uid: T1 },
    ]
    expect(todos(CEO, done)[0].what).toBe('대표 최종결재')
  })

  it('결재가 끝나면 회계가 지급을 들고 있다', () => {
    const done: ApprovalRec[] = [
      { eventId: 'ev1', kind: 'accounting', uid: ACC_A },
      { eventId: 'ev1', kind: 'accounting', uid: ACC_B },
      { eventId: 'ev1', kind: 'confirm', uid: T1 },
      { eventId: 'ev1', kind: 'ceo', uid: CEO },
    ]
    expect(todos(ACC_A, done)[0].what).toBe('지급')
  })

  it('작성중과 지급완료는 아무 차례도 아니다', () => {
    expect(todos(ACC_A, [], ev('draft'))).toEqual([])
    expect(todos(ACC_A, [], ev('paid'))).toEqual([])
  })

  it('안 끝난 정산만 진행중으로 본다', () => {
    const list = [ev('draft'), ev('submitted'), ev('paid')]
    expect(settleOpen(list)).toHaveLength(1)
  })
})
