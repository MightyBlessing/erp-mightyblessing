import { describe, expect, it } from 'vitest'
import {
  addCoop,
  addStep,
  coopPick,
  drafterFirst,
  moveStep,
  pickable,
  removeStep,
  stepRoleLabel,
} from './line'
import type { Step } from './doc'
import type { Role } from '../settle/progress'

const roles: Record<string, Role> = {
  acc1: 'accounting',
  acc2: 'accounting',
  boss: 'ceo',
  t1: 'member',
}

const S = (uid: string, state: Step['state'] = 'pending', role?: string): Step => ({
  uid,
  state,
  ...(role ? { role } : {}),
})

describe('결재선에 사람 넣기', () => {
  it('끝에 붙는다', () => {
    expect(addStep([S('a')], 'b').map((s) => s.uid)).toEqual(['a', 'b'])
  })

  it('같은 사람은 두 번 안 들어간다', () => {
    /* 두 번 들어가면 자기 차례가 두 번 와서, 누가 아직 안 봤는지
       셀 수가 없다. */
    expect(addStep([S('a')], 'a')).toHaveLength(1)
  })

  it('지우면 그 자리만 빠진다', () => {
    expect(removeStep([S('a'), S('b'), S('c')], 1).map((s) => s.uid)).toEqual(['a', 'c'])
  })
})

describe('기안 자리는 올린 사람 것이다', () => {
  it('결재선이 비어 있으면 올린 사람을 세운다', () => {
    /* 슬랙에서 온 초안이 이랬다. 비워 두면 그 자리까지 골라야 했다. */
    expect(drafterFirst([], 't1').map((s) => s.uid)).toEqual(['t1'])
  })

  it('남이 맨 위에 있으면 올린 사람을 그 앞에 세운다', () => {
    /* 남의 이름으로 기안한 문서를 만들 수 있던 구멍이다. */
    expect(drafterFirst([S('boss'), S('acc1')], 't1').map((s) => s.uid)).toEqual([
      't1',
      'boss',
      'acc1',
    ])
  })

  it('이미 맨 위면 그대로 둔다', () => {
    const out = drafterFirst([S('t1'), S('boss')], 't1')
    expect(out.map((s) => s.uid)).toEqual(['t1', 'boss'])
  })

  it('아래에 있던 올린 사람은 도장을 지키며 올라온다', () => {
    const out = drafterFirst([S('boss'), S('t1', 'approved')], 't1')
    expect(out.map((s) => s.uid)).toEqual(['t1', 'boss'])
    expect(out[0].state).toBe('approved')
  })

  it('두 번 들어가지 않는다', () => {
    expect(drafterFirst([S('t1'), S('boss')], 't1')).toHaveLength(2)
  })

  it('협조 표를 달고 있어도 맨 위는 기안이다', () => {
    /* 안 떼면 1번 칸이 「협조」로 찍힌다. */
    const out = drafterFirst([S('boss'), S('t1', 'pending', 'coop')], 't1')
    expect(out[0].role).toBeUndefined()
    expect(stepRoleLabel(out[0], 0)).toBe('기안')
  })

  it('올린 사람을 모르면 손대지 않는다', () => {
    /* 슬랙 메일과 ERP 메일이 달라 계정을 못 찾은 초안이다. */
    const was = [S('boss')]
    expect(drafterFirst(was, '')).toBe(was)
  })
})

describe('회계 협조', () => {
  it('기안자 바로 뒤에 끼운다', () => {
    /* 결재가 다 끝난 뒤에 회계가 보면 이미 늦다. */
    const out = addCoop([S('t1'), S('boss')], 'acc1')
    expect(out.map((s) => s.uid)).toEqual(['t1', 'acc1', 'boss'])
    expect(out[1].role).toBe('coop')
  })

  it('결재선이 비어 있으면 맨 앞에', () => {
    expect(addCoop([], 'acc1').map((s) => s.uid)).toEqual(['acc1'])
  })

  it('이미 들어간 회계는 다시 안 고른다', () => {
    expect(coopPick({ id: 'd', type: 'expense', steps: [S('acc1')] }, roles)).toEqual(['acc2'])
  })

  it('회계가 다 들어가 있으면 고를 사람이 없다', () => {
    const d = { id: 'd', type: 'expense', steps: [S('acc1'), S('acc2')] }
    expect(coopPick(d, roles)).toHaveLength(0)
  })
})

describe('차례 바꾸기', () => {
  it('아직 안 누른 자리끼리는 바뀐다', () => {
    expect(moveStep([S('a'), S('b')], 0, 1).map((s) => s.uid)).toEqual(['b', 'a'])
  })

  it('이미 승인한 자리는 안 움직인다', () => {
    /* 움직이면 「승인한 순서」와 「결재선 순서」가 어긋나서,
       나중에 누가 무엇을 보고 승인했는지 말할 수가 없다. */
    const L = [S('a', 'approved'), S('b')]
    expect(moveStep(L, 1, -1)).toBe(L)
  })

  it('끝에서 더 못 간다', () => {
    const L = [S('a'), S('b')]
    expect(moveStep(L, 1, 1)).toBe(L)
    expect(moveStep(L, 0, -1)).toBe(L)
  })
})

describe('고를 수 있는 사람', () => {
  const members = {
    acc1: { name: '김회계', email: 'acc1@mb.com' },
    boss: { name: '최대표', email: 'boss@mb.com' },
    t1: { name: '이팀원', email: 't1@mb.com' },
  }

  it('이미 결재선에 있는 사람은 빠진다', () => {
    expect(pickable([S('acc1')], members, '')).toEqual(['t1', 'boss'])
  })

  it('이름으로 찾는다', () => {
    expect(pickable([], members, '회계')).toEqual(['acc1'])
  })

  it('메일로도 찾는다', () => {
    expect(pickable([], members, 'boss@')).toEqual(['boss'])
  })

  it('가나다순으로 준다', () => {
    expect(pickable([], members, '')).toEqual(['acc1', 't1', 'boss'])
  })
})

describe('결재란 이름', () => {
  it('맨 위는 기안', () => {
    expect(stepRoleLabel(S('a'), 0)).toBe('기안')
  })
  it('그 뒤는 결재', () => {
    expect(stepRoleLabel(S('b'), 1)).toBe('결재')
  })
  it('협조는 자리와 상관없이 협조', () => {
    expect(stepRoleLabel(S('c', 'pending', 'coop'), 0)).toBe('협조')
  })
})
