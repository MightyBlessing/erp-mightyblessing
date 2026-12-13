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

  it('결재에 올라간 뒤에는 누구나 고친다', () => {
    /* 회계가 보다가 틀린 걸 고쳐야 하는 자리다. 그때부터는
       누가 무엇을 바꿨는지 변경 이력에 남는다. */
    expect(settleEditable({ status: 'submitted', createdBy: ME }, OTHER)).toBe(
      true,
    )
    expect(settleEditable({ status: 'approved', createdBy: ME }, OTHER)).toBe(
      true,
    )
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
