import { describe, it, expect } from 'vitest'
import { spentBiz, spentOf, budgetTotals, rateOf, type Budget } from './budget'
import type { LedRowFull } from './ledger'

function row(p: Partial<LedRowFull>): LedRowFull {
  return { id: 'x', on: '2026-12-01', dir: 'out', amt: 0, bank: 'b1', ...p }
}

const led: LedRowFull[] = [
  row({ id: '1', on: '2026-03-10', dir: 'out', amt: 300_000, biz: '가. 경상운영' }),
  row({ id: '2', on: '2026-12-02', dir: 'out', amt: 500_000, biz: '가. 경상운영' }),
  row({ id: '3', on: '2026-12-05', dir: 'in', amt: 900_000, biz: '가. 경상운영' }),
  row({ id: '4', on: '2026-12-06', dir: 'move', amt: 800_000, biz: '가. 경상운영', to: 'b2' }),
  row({ id: '5', on: '2025-12-06', dir: 'out', amt: 111, biz: '가. 경상운영' }),
  row({ id: '6', on: '2026-12-07', dir: 'out', amt: 222, biz: '나. 교육훈련' }),
]

describe('집행액은 장부에서 센다', () => {
  it('그 해 그 사업의 출금만', () => {
    expect(spentBiz(led, '가. 경상운영', '2026')).toBe(800_000)
  })

  it('입금은 안 센다', () => {
    // 90만 입금이 섞여 있어도 집행액은 출금만이다.
    // 입금이 집행액에 더해지면 예산이 가짜로 소진된다.
    const withIn = [...led, row({ on: '2026-12-09', dir: 'in', amt: 5_000_000, biz: '가. 경상운영' })]
    expect(spentBiz(withIn, '가. 경상운영', '2026')).toBe(
      spentBiz(led, '가. 경상운영', '2026'),
    )
  })

  it('통장 이동은 회사 밖으로 나간 게 아니다', () => {
    // 80만 이동이 집행액에 들어가면 예산이 가짜로 소진된다
    expect(spentBiz(led, '가. 경상운영', '2026')).toBe(300_000 + 500_000)
  })

  it('다른 해는 안 센다', () => {
    expect(spentBiz(led, '가. 경상운영', '2025')).toBe(111)
  })

  it('달을 주면 그 달만', () => {
    expect(spentBiz(led, '가. 경상운영', '2026', '12')).toBe(500_000)
    expect(spentBiz(led, '가. 경상운영', '2026', '03')).toBe(300_000)
  })
})

describe('행사 예산은 그 행사 지출로 센다', () => {
  it('행사 예산', () => {
    const l = [
      row({ ev: 'e1', dir: 'out', amt: 400_000 }),
      row({ ev: 'e1', dir: 'in', amt: 999_999 }),
      row({ ev: 'e2', dir: 'out', amt: 1 }),
    ]
    const b: Budget = { id: 'b', y: '2026', ev: 'e1', amt: 1_000_000 }
    expect(spentOf(b, l)).toBe(400_000)
    expect(rateOf(b, l)).toBeCloseTo(0.4)
  })
})

describe('합계', () => {
  it('예산과 집행을 더하고 남은 돈을 낸다', () => {
    const list: Budget[] = [
      { id: 'b1', y: '2026', biz: '가. 경상운영', amt: 1_000_000 },
      { id: 'b2', y: '2026', biz: '나. 교육훈련', amt: 1_000 },
    ]
    const t = budgetTotals(list, led)
    expect(t.plan).toBe(1_001_000)
    expect(t.used).toBe(800_000 + 222)
    expect(t.left).toBe(1_001_000 - 800_222)
  })

  it('예산이 0이면 소진율은 0 — 0으로 나누지 않는다', () => {
    expect(budgetTotals([{ id: 'b', y: '2026', biz: 'x', amt: 0 }], led).rate).toBe(0)
    expect(rateOf({ id: 'b', y: '2026', biz: 'x', amt: 0 }, led)).toBe(0)
  })
})
