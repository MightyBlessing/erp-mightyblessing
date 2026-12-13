import { describe, it, expect } from 'vitest'
import {
  acctList,
  groupKey,
  paidOn,
  paidPatch,
  payKey,
  payLate,
  payState,
  schedOn,
  sumDocs,
} from './pay'
import type { Doc } from '../docs/doc'

const ok = [{ uid: 'u1', state: 'approved' as const }]

function doc(o: Partial<Doc>): Doc {
  return {
    id: 'd1',
    type: 'expense',
    status: 'submitted',
    steps: ok,
    items: [{ qty: 1, price: 10000 }],
    ...o,
  } as Doc
}

describe('지급 상태', () => {
  it('예정을 잡으면 sched, 나가면 paid', () => {
    expect(payState(doc({}))).toBe('pending')
    expect(payState(doc({ pay: { schedOn: '2026-12-20' } }))).toBe('sched')
    expect(payState(doc({ pay: { state: 'paid', on: '2026-12-10' } }))).toBe('paid')
    /* 예정을 잡아뒀다가 나간 건은 paid 다 — 둘 다 들고 있어도 */
    expect(
      payState(doc({ pay: { state: 'paid', on: '2026-12-10', schedOn: '2026-12-20' } })),
    ).toBe('paid')
  })

  it('예정일이 지났는데 안 나갔으면 늦은 것이다', () => {
    expect(payLate(doc({ pay: { schedOn: '2026-12-01' } }), '2026-12-09')).toBe(true)
    expect(payLate(doc({ pay: { schedOn: '2026-12-20' } }), '2026-12-09')).toBe(false)
    /* 나간 건은 늦은 게 아니다 */
    expect(
      payLate(doc({ pay: { state: 'paid', on: '2026-12-05', schedOn: '2026-12-01' } }), '2026-12-09'),
    ).toBe(false)
    expect(schedOn(doc({ pay: { schedOn: '2026-12-01T00:00:00Z' } }))).toBe('2026-12-01')
  })

  it('이체일은 on 을 쓰고, 없는 옛 건만 at 을 쓴다', () => {
    /* at 은 「언제 버튼을 눌렀나」일 뿐이라 월말·월초에 어긋난다 */
    expect(paidOn(doc({ pay: { state: 'paid', on: '2026-11-30', at: '2026-12-01T02:00:00Z' } })))
      .toBe('2026-11-30')
    expect(paidOn(doc({ pay: { state: 'paid', at: '2026-12-01T02:00:00Z' } }))).toBe('2026-12-01')
  })
})

describe('지급 목록', () => {
  const list: Doc[] = [
    doc({ id: 'a', pay: { state: 'paid', on: '2026-12-01' } }),
    doc({ id: 'b', pay: { schedOn: '2026-12-20' } }),
    doc({ id: 'c', date: '2026-12-05' }),
    doc({ id: 'x', type: 'official' }),
    doc({ id: 'y', status: 'draft', steps: [{ uid: 'u1', state: 'pending' }] }),
  ]

  it('승인이 끝난 지출결의서만 모은다', () => {
    expect(acctList(list, 'all').map((d) => d.id)).toEqual(['b', 'c', 'a'])
    expect(acctList(list, 'pending').map((d) => d.id)).toEqual(['b', 'c'])
    expect(acctList(list, 'paid').map((d) => d.id)).toEqual(['a'])
  })

  it('기준 날짜는 나간 날, 아직인 건 주기로 한 날', () => {
    expect(payKey(list[0])).toBe('2026-12-01')
    expect(payKey(list[1])).toBe('2026-12-20')
    expect(payKey(list[2])).toBe('2026-12-05')
  })

  it('합계는 내역의 합이다', () => {
    expect(sumDocs([doc({ items: [{ qty: 2, price: 1500 }] })])).toBe(3000)
  })

  it('행사를 안 적은 줄은 숨기지 않고 모은다', () => {
    const ev = (id: string) => (id === 'e1' ? '성탄 공연' : '')
    expect(groupKey(doc({ eventId: 'e1' }), 'event', ev)).toBe('성탄 공연')
    expect(groupKey(doc({}), 'event', ev)).toBe('행사 미지정')
    expect(groupKey(doc({ account: '' }), 'account', ev)).toBe('기타')
    expect(groupKey(doc({ method: 'card' }), 'method', ev)).toBe('마블 법인카드')
    /* 자기 돈으로 쓴 건은 「현금」이 아니라 따로 묶여야 돌려줄 게 보인다 */
    expect(groupKey(doc({ method: 'adv' }), 'method', ev)).toBe('개인 대납 (돌려받기)')
  })
})

describe('지급 기록', () => {
  it('잡아뒀던 예정일은 지우지 않는다', () => {
    const p = paidPatch(doc({ pay: { schedOn: '2026-12-01' } }), '2026-12-09', 'u1', '국민은행')
    expect(p).toMatchObject({
      state: 'paid',
      on: '2026-12-09',
      by: 'u1',
      memo: '국민은행',
      schedOn: '2026-12-01',
      amount: 10000,
    })
  })

  it('예정을 안 잡았으면 schedOn 은 아예 없다', () => {
    const p = paidPatch(doc({}), '2026-12-09', 'u1', '')
    expect('schedOn' in p).toBe(false)
  })
})
