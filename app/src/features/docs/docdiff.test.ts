import { describe, it, expect } from 'vitest'
import { docDiff, docDiffLine, docMoneyHit } from './docdiff'
import type { Doc } from './doc'

const base: Doc = { id: 'd1', type: 'expense', subject: '사무용품', payee: '아무개' }

describe('docDiff', () => {
  it('안 바뀌었으면 빈 줄이다', () => {
    expect(docDiff(base, { ...base })).toEqual([])
  })

  it('한쪽이 없으면 비교하지 않는다', () => {
    expect(docDiff(undefined, base)).toEqual([])
    expect(docDiff(base, undefined)).toEqual([])
  })

  it('바뀐 칸을 한국말 이름으로 적는다', () => {
    const r = docDiff(base, { ...base, payee: '다른이' })
    expect(r).toEqual([{ k: 'payee', l: '받는 사람', from: '아무개', to: '다른이' }])
  })

  it('비어 있던 칸은 「비어 있음」이라고 적는다', () => {
    const r = docDiff(base, { ...base, note: '급합니다' })
    expect(r[0]).toEqual({ k: 'note', l: '비고', from: '비어 있음', to: '급합니다' })
  })

  it('지출은 품목 줄 수가 아니라 합계가 바뀌어야 잡는다', () => {
    const a = { ...base, items: [{ qty: 1, price: 1000 }] }
    const b = { ...base, items: [{ qty: 1, price: 500 }, { qty: 1, price: 500 }] }
    expect(docDiff(a, b).some((r) => r.k === 'items')).toBe(false)
    const c = { ...base, items: [{ qty: 2, price: 1000 }] }
    const hit = docDiff(a, c).find((r) => r.k === 'items')
    expect(hit?.l).toBe('금액')
  })

  it('본문은 길어서 바뀌었다는 것만 적는다', () => {
    const r = docDiff(base, { ...base, paras: ['한 줄'] })
    expect(r).toEqual([{ k: 'paras', l: '본문', from: '', to: '고쳤습니다' }])
  })

  it('지출이 아닌 문서는 합계를 보지 않는다', () => {
    const a: Doc = { id: 'd2', type: 'official', subject: '공문' }
    expect(docDiff(a, { ...a, subject: '다른 공문' }).every((r) => r.k !== 'items')).toBe(true)
  })
})

describe('docMoneyHit', () => {
  it('돈에 관한 칸이면 참이다', () => {
    expect(docMoneyHit(docDiff(base, { ...base, payee: '다른이' }))).toBe(true)
  })

  it('제목만 바뀌었으면 거짓이다', () => {
    expect(docMoneyHit(docDiff(base, { ...base, subject: '다른 제목' }))).toBe(false)
  })
})

describe('docDiffLine', () => {
  it('바뀐 것을 한 줄로 잇는다', () => {
    const r = docDiff(base, { ...base, payee: '다른이', note: '급함' })
    expect(docDiffLine(r)).toContain('받는 사람 아무개 → 다른이')
  })

  it('세 가지까지만 적는다', () => {
    const r = docDiff(base, {
      ...base,
      payee: '가',
      note: '나',
      bank: '다',
      account: '라',
      method: '마',
    })
    expect(docDiffLine(r).split(', ')).toHaveLength(3)
  })

  it('없던 칸은 화살표 없이 적는다', () => {
    expect(docDiffLine([{ k: 'paras', l: '본문', from: '', to: '고쳤습니다' }])).toBe(
      '본문 고쳤습니다',
    )
  })
})
