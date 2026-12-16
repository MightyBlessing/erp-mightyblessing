import { describe, it, expect } from 'vitest'
import { settleEditable, settleLockWhy } from './edit'

const ME = 'u-me'
const OTHER = 'u-other'

describe('정산을 누가 고치나', () => {
  it('작성중은 적은 사람만 고친다', () => {
    const ev = { status: 'draft', createdBy: ME }
    expect(settleEditable(ev, ME)).toBe(true)
    expect(settleEditable(ev, OTHER)).toBe(false)
  })

  it('관리자는 작성중도 고친다', () => {
    /* 적은 사람이 나간 뒤에도 손볼 사람이 하나는 있어야 한다. */
    expect(settleEditable({ status: 'draft', createdBy: ME }, OTHER, true)).toBe(
      true,
    )
  })

  it('적은 사람이 안 남은 옛 행사는 막지 않는다', () => {
    expect(settleEditable({ status: 'draft' }, OTHER)).toBe(true)
    expect(settleEditable({}, OTHER)).toBe(true)
  })

  it('결재에 올라간 뒤에는 올린 사람과 회계만 고친다', () => {
    /* 확인하라고 연 화면이 고치는 화면이기도 하면, 자기 금액을
       보러 들어온 팀원이 그 자리에서 숫자를 바꿀 수 있다. */
    const ev = { status: 'submitted', createdBy: ME }
    expect(settleEditable(ev, ME)).toBe(true)
    expect(settleEditable(ev, OTHER)).toBe(false)
    expect(settleEditable(ev, OTHER, { acc: true })).toBe(true)
    expect(settleEditable(ev, OTHER, { admin: true })).toBe(true)
  })

  it('최종 승인된 뒤에도 같다', () => {
    const ev = { status: 'approved', createdBy: ME }
    expect(settleEditable(ev, OTHER)).toBe(false)
    expect(settleEditable(ev, OTHER, { acc: true })).toBe(true)
  })

  /* 셋째 자리가 isAdmin 하나이던 때의 부름이 남아 있어도
     그때와 같게 움직여야 한다. */
  it('셋째 자리에 불리언을 넘기면 관리자로 읽는다', () => {
    const ev = { status: 'submitted', createdBy: ME }
    expect(settleEditable(ev, OTHER, true)).toBe(true)
    expect(settleEditable(ev, OTHER, false)).toBe(false)
  })

  it('결재중에 못 고치는 사람에게는 의견을 남기라고 한다', () => {
    const why = settleLockWhy({ status: 'submitted', createdBy: ME }, OTHER)
    expect(why).toContain('올린 사람과 회계')
    expect(why).toContain('의견')
  })

  it('지급이 끝나면 적은 사람도 관리자도 못 고친다', () => {
    const ev = { status: 'paid', createdBy: ME }
    expect(settleEditable(ev, ME)).toBe(false)
    expect(settleEditable(ev, ME, true)).toBe(false)
  })

  it('못 고치는 까닭을 적어 준다', () => {
    expect(settleLockWhy({ status: 'draft', createdBy: ME }, ME)).toBe('')
    expect(
      settleLockWhy({ status: 'draft', createdBy: ME }, OTHER, false, '아무개'),
    ).toContain('아무개')
    expect(settleLockWhy({ status: 'paid', createdBy: ME }, ME)).toContain(
      '지급이 끝난',
    )
  })
})
