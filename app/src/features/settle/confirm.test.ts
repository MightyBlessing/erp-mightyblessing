/* 사람 이름과 금액은 전부 지어낸 것이다. 저장소가 공개다. */

import { describe, it, expect } from 'vitest'
import { confirmListOf } from './confirm'
import type { MbEvent, Member, Person } from '../../types/db'
import type { Role } from './progress'

const people: Record<string, Person & { uid?: string }> = {
  p1: { id: 'p1', name: '한사람', uid: 'u1' },
  p2: { id: 'p2', name: '두사람', uid: 'u2' },
  p3: { id: 'p3', name: '세사람', uid: 'u3' },
  p4: { id: 'p4', name: '넷사람' } /* 계정 없음 */,
  p5: { id: 'p5', name: '다섯사람', uid: 'u5' } /* 계정이 지워졌다 */,
}
const members: Record<string, Member> = {
  u1: { uid: 'u1' },
  u2: { uid: 'u2' },
  u3: { uid: 'u3' },
}
const roles: Record<string, Role> = { u1: 'accounting', u2: 'ceo', u3: 'member' }

function ev(ms: MbEvent['members']): MbEvent {
  return { id: 'ev1', name: '행사', status: 'submitted', members: ms }
}

describe('팀원 확인 대상', () => {
  it('계정이 연결된 팀원만 센다', () => {
    const r = confirmListOf(ev([{ n: '세사람', pid: 'p3' }]), people, members)
    expect(r.uids).toEqual(['u3'])
    expect(r.noAcct).toBe(0)
  })

  it('이름이 비어 있는 줄은 아무것도 아니다', () => {
    /* 「+ 팀원 추가」를 눌러 두고 안 채운 줄이 표 끝에 남는다.
       그걸 세는 바람에 「계정 없는 분 5명」이 떴다. */
    const r = confirmListOf(
      ev([{ n: '세사람', pid: 'p3' }, { n: '' }, {}, { n: '   ' }]),
      people,
      members,
    )
    expect(r.uids).toEqual(['u3'])
    expect(r.noAcct).toBe(0)
  })

  it('이름은 있는데 계정이 없으면 세어서 알려준다', () => {
    const r = confirmListOf(
      ev([
        { n: '세사람', pid: 'p3' },
        { n: '넷사람', pid: 'p4' },
        { n: '명부에도 없는 사람' },
      ]),
      people,
      members,
    )
    expect(r.uids).toEqual(['u3'])
    expect(r.noAcct).toBe(2)
    /* 「두 명」만 적으면 어느 줄인지 못 찾는다. */
    expect(r.noAcctNames).toEqual(['넷사람', '명부에도 없는 사람'])
  })

  it('명부에는 uid 가 있어도 구성원 목록에 없으면 못 누른다', () => {
    const r = confirmListOf(ev([{ n: '다섯사람', pid: 'p5' }]), people, members)
    expect(r.uids).toEqual([])
    expect(r.noAcct).toBe(1)
  })

  it('회계와 대표는 확인 대상에서 뺀다', () => {
    /* 회계 둘이 검토를 누른 것만으로 과반이 차 버리면, 정작 돈을
       받는 팀원은 한 명도 안 보고 넘어간다. */
    const r = confirmListOf(
      ev([
        { n: '한사람', pid: 'p1' },
        { n: '두사람', pid: 'p2' },
        { n: '세사람', pid: 'p3' },
      ]),
      people,
      members,
      roles,
    )
    expect(r.uids).toEqual(['u3'])
    expect(r.skipped).toBe(2)
    expect(r.noAcct).toBe(0)
  })

  it('역할을 안 주면 아무도 안 뺀다', () => {
    const r = confirmListOf(
      ev([
        { n: '한사람', pid: 'p1' },
        { n: '두사람', pid: 'p2' },
        { n: '세사람', pid: 'p3' },
      ]),
      people,
      members,
    )
    expect(r.uids).toEqual(['u1', 'u2', 'u3'])
    expect(r.skipped).toBe(0)
  })

  it('같은 사람이 두 줄이어도 한 번만 센다', () => {
    const r = confirmListOf(
      ev([
        { n: '세사람', pid: 'p3' },
        { n: '세사람', pid: 'p3' },
      ]),
      people,
      members,
      roles,
    )
    expect(r.uids).toEqual(['u3'])
  })

  it('회계가 두 줄이어도 뺀 사람은 한 명으로 센다', () => {
    const r = confirmListOf(
      ev([
        { n: '한사람', pid: 'p1' },
        { n: '한사람', pid: 'p1' },
        { n: '세사람', pid: 'p3' },
      ]),
      people,
      members,
      roles,
    )
    expect(r.skipped).toBe(1)
    expect(r.uids).toEqual(['u3'])
  })
})
