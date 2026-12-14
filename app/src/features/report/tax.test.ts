/* 자료는 전부 지어낸 것이다. 저장소가 공개라 실제 장부를 넣지 않는다. */

import { describe, it, expect } from 'vitest'
import {
  taxBook,
  termMonths,
  termYms,
  isProof,
  yearOf,
  NO_WAY,
} from './tax'
import type { LedRowFull } from '../acct/ledger'

let n = 0
function row(p: Partial<LedRowFull>): LedRowFull {
  return {
    id: 'r' + ++n,
    on: '2026-02-01',
    dir: 'out',
    amt: 0,
    bank: 'b1',
    ...p,
  } as LedRowFull
}

describe('기간', () => {
  it('1 기는 1~6 월, 2 기는 7~12 월이다', () => {
    expect(termMonths('h1')).toEqual([1, 2, 3, 4, 5, 6])
    expect(termMonths('h2')).toEqual([7, 8, 9, 10, 11, 12])
    expect(termMonths('year').length).toBe(12)
  })

  it('달 이름은 YYYY-MM 으로 낸다', () => {
    expect(termYms('2026', 'h1')[0]).toBe('2026-01')
    expect(termYms('2026', 'h2')[5]).toBe('2026-12')
  })
})

describe('증빙', () => {
  it('세금계산서·현금영수증·카드는 증빙으로 본다', () => {
    expect(isProof('세금계산서')).toBe(true)
    expect(isProof('현금영수증')).toBe(true)
    expect(isProof('세훈카드')).toBe(true)
    expect(isProof('준철카드(신용)')).toBe(true)
  })

  it('이체와 현금은 증빙이 아니다', () => {
    expect(isProof('계좌이체')).toBe(false)
    expect(isProof('현금')).toBe(false)
    expect(isProof('')).toBe(false)
  })
})

describe('기초자료', () => {
  const rows = [
    row({ on: '2026-02-01', dir: 'in', amt: 5000000, biz: '다. 예배운영', way: '세금계산서' }),
    row({ on: '2026-03-01', dir: 'out', amt: 1000000, biz: '가. 운영비', way: '세금계산서' }),
    row({ on: '2026-03-02', dir: 'out', amt: 300000, biz: '가. 운영비', way: '세훈카드' }),
    row({ on: '2026-03-03', dir: 'out', amt: 200000, biz: '가. 운영비', way: '계좌이체' }),
    row({ on: '2026-03-04', dir: 'out', amt: 100000, biz: '가. 운영비' }),
    row({ on: '2026-08-01', dir: 'out', amt: 9000000, biz: '라. 사업비', way: '계좌이체' }),
    row({ on: '2026-03-05', dir: 'move', amt: 7000000, to: 'b2' }),
  ]

  it('1 기만 센다 — 2 기 줄은 안 든다', () => {
    const b = taxBook(rows, 'h1')
    expect(b.salesSum).toBe(5000000)
    expect(b.buysSum).toBe(1600000)
  })

  it('통장 이동은 양쪽 어디에도 안 든다', () => {
    const b = taxBook(rows, 'year')
    expect(b.sales.some((r) => r.dir === 'move')).toBe(false)
    expect(b.buys.some((r) => r.dir === 'move')).toBe(false)
  })

  it('증빙 있는 매입과 없는 매입을 가른다', () => {
    const b = taxBook(rows, 'h1')
    expect(b.proofSum).toBe(1300000)
    expect(b.noProofSum).toBe(300000)
    expect(b.proofSum + b.noProofSum).toBe(b.buysSum)
  })

  it('결제방법이 비면 한자리에 모은다', () => {
    const b = taxBook(rows, 'h1')
    const g = b.buysBy.find((x) => x.way === NO_WAY)!
    expect(g.n).toBe(1)
    expect(g.proof).toBe(false)
  })

  it('결제방법별로 큰 것부터 선다', () => {
    const b = taxBook(rows, 'h1')
    expect(b.buysBy[0].way).toBe('세금계산서')
    expect(b.buysBy.reduce((a, g) => a + g.sum, 0)).toBe(b.buysSum)
  })

  it('사업별 수지를 낸다', () => {
    const b = taxBook(rows, 'h1')
    expect(b.byBiz.find((x) => x.biz === '가. 운영비')!.outSum).toBe(1600000)
    expect(b.byBiz.find((x) => x.biz === '다. 예배운영')!.net).toBe(5000000)
  })

  it('달은 귀속 월로 묶는다', () => {
    /* 7/1 에 나갔지만 6 월 몫인 줄은 1 기에 들어야 총괄과 같아진다. */
    const r = [row({ on: '2026-07-01', ym: 6, dir: 'out', amt: 500 })]
    expect(taxBook(r, 'h1').buysSum).toBe(500)
    expect(taxBook(r, 'h2').buysSum).toBe(0)
  })

  it('거래는 날짜순으로 낸다', () => {
    const b = taxBook(rows, 'h1')
    expect(b.buys.map((r) => r.on)).toEqual([
      '2026-03-01',
      '2026-03-02',
      '2026-03-03',
      '2026-03-04',
    ])
  })
})

describe('해 고르기', () => {
  it('줄이 가장 많은 해를 고른다', () => {
    const rows = [
      row({ on: '2025-12-30' }),
      row({ on: '2026-01-02' }),
      row({ on: '2026-02-02' }),
    ]
    expect(yearOf(rows)).toBe('2026')
  })

  it('날짜가 없으면 올해로 둔다', () => {
    expect(yearOf([row({ on: '' as never })])).toMatch(/^\d{4}$/)
  })
})
