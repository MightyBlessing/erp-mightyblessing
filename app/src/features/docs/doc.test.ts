import { describe, it, expect } from 'vitest'
import {
  docStatus,
  currentStep,
  docTurn,
  isMyTurn,
  isSlackDraft,
  canEditNow,
  docList,
  docNoPrefix,
  nextDocNo,
  type Doc,
  type Step,
} from './doc'

const ME = 'u-me'
const A = 'u-a'
const B = 'u-b'

function doc(p: Partial<Doc> = {}): Doc {
  return { id: 'd1', type: 'official', ...p }
}
function steps(...st: [string, Step['state']][]): Step[] {
  return st.map(([uid, state]) => ({ uid, state }))
}

describe('문서 상태는 결재선에서 나온다', () => {
  it('아무도 안 눌렀으면 결재대기', () => {
    expect(docStatus(doc({ steps: steps([A, 'pending'], [B, 'pending']) }))).toBe(
      'submitted',
    )
  })

  it('한 명이라도 눌렀으면 진행중', () => {
    expect(docStatus(doc({ steps: steps([A, 'approved'], [B, 'pending']) }))).toBe(
      'progress',
    )
  })

  it('전원이 눌렀으면 승인완료', () => {
    expect(docStatus(doc({ steps: steps([A, 'approved'], [B, 'approved']) }))).toBe(
      'approved',
    )
  })

  it('한 명이라도 반려하면 반려다 — 뒷사람이 승인해도', () => {
    expect(
      docStatus(doc({ steps: steps([A, 'rejected'], [B, 'approved']) })),
    ).toBe('rejected')
  })

  it('작성중·취소·반려는 저장된 값을 그대로 쓴다', () => {
    expect(docStatus(doc({ status: 'draft', steps: steps([A, 'approved']) }))).toBe(
      'draft',
    )
    expect(docStatus(doc({ status: 'canceled' }))).toBe('canceled')
  })

  it('결재선이 비어 있으면 승인완료가 아니다', () => {
    // every() 는 빈 배열에 true 라서, 결재선 없는 문서가
    // 아무도 안 보고 승인완료가 되어버릴 수 있다
    expect(docStatus(doc({ steps: [] }))).toBe('submitted')
  })
})

describe('지금 누구 차례인가', () => {
  it('아직 안 누른 첫 자리', () => {
    const d = doc({ steps: steps([A, 'approved'], [B, 'pending'], [ME, 'pending']) })
    expect(currentStep(d)).toBe(1)
    expect(docTurn(d)).toBe(B)
    expect(isMyTurn(d, B)).toBe(true)
    expect(isMyTurn(d, ME)).toBe(false)
  })

  it('끝난 문서는 차례가 없다', () => {
    const d = doc({ steps: steps([A, 'approved']) })
    expect(docTurn(d)).toBeNull()
    expect(isMyTurn(d, A)).toBe(false)
  })

  it('반려된 문서는 차례가 없다', () => {
    const d = doc({ steps: steps([A, 'rejected'], [B, 'pending']) })
    expect(docTurn(d)).toBeNull()
  })
})

describe('누가 고칠 수 있나', () => {
  it('작성중이면 기안자', () => {
    const d = doc({ status: 'draft', drafter: ME })
    expect(canEditNow(d, ME, false)).toBe(true)
    expect(canEditNow(d, A, false)).toBe(false)
  })

  it('작성중이면 관리자도', () => {
    expect(canEditNow(doc({ status: 'draft', drafter: ME }), A, true)).toBe(true)
  })

  it('결재가 도는 중이면 지금 차례인 사람만', () => {
    const d = doc({ steps: steps([A, 'pending'], [B, 'pending']) })
    expect(canEditNow(d, A, false)).toBe(true)
    expect(canEditNow(d, B, false)).toBe(false)
    // 관리자라도 남의 차례를 가로채지 않는다
    expect(canEditNow(d, B, true)).toBe(false)
  })

  it('끝난 문서는 아무도 못 고친다', () => {
    const d = doc({ steps: steps([A, 'approved']) })
    expect(canEditNow(d, A, true)).toBe(false)
  })
})

describe('슬랙에서 들어온 임자 없는 초안', () => {
  it('임자가 없어야 슬랙 초안이다', () => {
    expect(isSlackDraft(doc({ fromSlack: true, status: 'draft' }))).toBe(true)
    expect(
      isSlackDraft(doc({ fromSlack: true, status: 'draft', drafter: ME })),
    ).toBe(false)
  })

  it('「내 문서」에 뜬다 — 아무 탭에도 안 뜨면 영영 묻힌다', () => {
    const d = doc({ id: 'slack', fromSlack: true, status: 'draft' })
    const mine = docList([d], 'mine', ME)
    expect(mine.map((x) => x.id)).toEqual(['slack'])
  })
})

describe('목록 거르기', () => {
  const all = [
    doc({ id: '1', drafter: ME, status: 'draft', updatedAt: '2026-12-01' }),
    doc({ id: '2', steps: steps([ME, 'pending']), updatedAt: '2026-12-02' }),
    doc({ id: '3', steps: steps([A, 'approved'], [B, 'pending']), updatedAt: '2026-12-03' }),
    doc({ id: '4', steps: steps([A, 'approved']), updatedAt: '2026-12-04' }),
    doc({ id: '5', steps: steps([A, 'rejected']), updatedAt: '2026-12-05' }),
  ]

  it('내 문서', () => {
    expect(docList(all, 'mine', ME).map((d) => d.id)).toEqual(['1'])
  })
  it('결재할 문서', () => {
    expect(docList(all, 'todo', ME).map((d) => d.id)).toEqual(['2'])
  })
  it('진행 중', () => {
    expect(docList(all, 'progress', ME).map((d) => d.id)).toEqual(['3', '2'])
  })
  it('승인 완료', () => {
    expect(docList(all, 'approved', ME).map((d) => d.id)).toEqual(['4'])
  })
  it('반려', () => {
    expect(docList(all, 'rejected', ME).map((d) => d.id)).toEqual(['5'])
  })
  it('최근 고친 것이 위로', () => {
    expect(docList(all, 'all', ME).map((d) => d.id)).toEqual(['5', '4', '3', '2', '1'])
  })
})

describe('문서번호', () => {
  it('2026년까지는 2024/2026 회기', () => {
    expect(docNoPrefix(2025)).toBe('마블 제2024/2026')
    expect(docNoPrefix(2026)).toBe('마블 제2024/2026')
  })

  it('2027년부터 두 해씩 묶는다', () => {
    expect(docNoPrefix(2027)).toBe('마블 제2027/2028')
    expect(docNoPrefix(2028)).toBe('마블 제2027/2028')
    expect(docNoPrefix(2029)).toBe('마블 제2029/2030')
    expect(docNoPrefix(2030)).toBe('마블 제2029/2030')
  })

  it('가장 큰 번호 다음으로 매긴다', () => {
    const all = [
      doc({ no: '마블 제2024/2026-003호' }),
      doc({ no: '마블 제2024/2026-014호' }),
      doc({ no: '마블 제2024/2026-007호' }),
    ]
    expect(nextDocNo(all, 'official', 2026)).toBe('마블 제2024/2026-015호')
  })

  it('지출결의서는 번호를 따로 센다', () => {
    const all = [
      doc({ type: 'official', no: '마블 제2024/2026-014호' }),
      doc({ type: 'expense', no: '마블 지출 2024/2026-002호' }),
    ]
    expect(nextDocNo(all, 'expense', 2026)).toBe('마블 지출 2024/2026-003호')
    expect(nextDocNo(all, 'official', 2026)).toBe('마블 제2024/2026-015호')
  })

  it('하나도 없으면 001호부터', () => {
    expect(nextDocNo([], 'official', 2026)).toBe('마블 제2024/2026-001호')
  })
})
