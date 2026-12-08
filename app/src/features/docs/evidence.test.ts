import { describe, it, expect } from 'vitest'
import {
  attLines,
  canAttach,
  canDeleteFile,
  evFiles,
  kb,
  overLimit,
  uploadError,
  type EvFile,
} from './evidence'
import type { Doc } from './doc'

const me = { isAdmin: false, isAccounting: false }
const acc = { isAdmin: false, isAccounting: true }
const admin = { isAdmin: true, isAccounting: false }

const draft = { id: 'd1', type: 'expense', status: 'draft', drafter: 'u1', steps: [] } as Doc
const approved = {
  id: 'd2',
  type: 'expense',
  drafter: 'u1',
  steps: [{ uid: 'u1', state: 'approved' }],
} as Doc
const letter = {
  id: 'd3',
  type: 'official',
  drafter: 'u1',
  steps: [{ uid: 'u1', state: 'approved' }],
} as Doc

describe('누가 붙일 수 있나', () => {
  it('작성중이면 기안자와 관리자', () => {
    expect(canAttach(draft, 'u1', me)).toBe(true)
    expect(canAttach(draft, 'u2', me)).toBe(false)
    expect(canAttach(draft, 'u2', admin)).toBe(true)
  })

  it('지출결의서는 승인 뒤에도 회계가 이체확인증을 붙인다', () => {
    expect(canAttach(approved, 'u1', me)).toBe(false)
    expect(canAttach(approved, 'u9', acc)).toBe(true)
    expect(canAttach(approved, 'u9', admin)).toBe(true)
  })

  it('공문은 이미 나간 문서라 손대지 않는다', () => {
    expect(canAttach(letter, 'u1', acc)).toBe(false)
    expect(canAttach(letter, 'u1', admin)).toBe(false)
  })

  it('결재가 도는 중에는 아무도 못 붙인다', () => {
    const inflight = {
      id: 'd4',
      type: 'expense',
      drafter: 'u1',
      steps: [{ uid: 'u1', state: 'approved' }, { uid: 'u2', state: 'pending' }],
    } as Doc
    expect(canAttach(inflight, 'u1', admin)).toBe(false)
  })
})

describe('누가 지울 수 있나', () => {
  const mine: EvFile = { n: '영수증.jpg', by: 'u1' }
  const theirs: EvFile = { n: '영수증.jpg', by: 'u2' }

  it('올린 사람만', () => {
    expect(canDeleteFile(draft, mine, 'u1', me)).toBe(true)
    expect(canDeleteFile(draft, theirs, 'u1', me)).toBe(false)
    expect(canDeleteFile(draft, theirs, 'u1', admin)).toBe(true)
  })

  it('지급이 끝난 건의 증빙은 관리자만 건드린다', () => {
    const paid = { ...approved, pay: { state: 'paid', on: '2026-12-01' } } as Doc
    expect(canDeleteFile(paid, { n: 'a', by: 'u9' }, 'u9', acc)).toBe(false)
    expect(canDeleteFile(paid, { n: 'a', by: 'u9' }, 'u9', admin)).toBe(true)
  })
})

describe('나머지', () => {
  it('빈 줄은 세지 않는다', () => {
    expect(evFiles({ files: [null, { n: 'a' }] } as unknown as Doc)).toHaveLength(1)
    expect(evFiles(null)).toEqual([])
  })

  it('붙임 한 줄은 확장자를 떼고 만든다', () => {
    expect(attLines([{ n: '행사 계획서.pdf' }, { n: '배치도' }])).toEqual([
      { t: '행사 계획서 1부.' },
      { t: '배치도 1부.' },
    ])
  })

  it('크기는 KB·MB 로', () => {
    expect(kb(900)).toBe('1KB')
    expect(kb(204800)).toBe('200KB')
    expect(kb(3 * 1048576)).toBe('3.0MB')
  })

  it('12개를 넘기면 거절한다', () => {
    expect(overLimit(10, 2)).toBe('')
    expect(overLimit(10, 3)).toContain('12개까지')
  })

  it('보관함이 거절하면 무엇을 해야 하는지로 바꿔 말한다', () => {
    expect(uploadError('Bucket not found')).toContain('storage.sql')
    expect(uploadError('new row violates row-level security policy')).toContain('권한')
    expect(uploadError('JWT expired')).toContain('로그인이 만료')
    expect(uploadError('그냥 실패')).toBe('그냥 실패')
  })
})
