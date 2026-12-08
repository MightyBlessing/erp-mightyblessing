import { describe, it, expect } from 'vitest'
import {
  bankBalance,
  filterLedger,
  sumLedger,
  ledgerMonths,
  type LedRowFull,
} from './ledger'
import type { Bank } from '../../types/db'

const 주거래: Bank & { open?: number; openOn?: string } = {
  id: 'b1',
  name: '주거래',
  open: 1_000_000,
}
const 운영: Bank & { open?: number; openOn?: string } = {
  id: 'b2',
  name: '운영',
  open: 0,
}

function row(p: Partial<LedRowFull>): LedRowFull {
  return { id: 'x', on: '2026-12-01', dir: 'out', amt: 0, bank: 'b1', ...p }
}

describe('통장 잔액', () => {
  it('이월금액에서 시작해 입금은 더하고 출금은 뺀다', () => {
    const rows = [
      row({ dir: 'in', amt: 500_000 }),
      row({ dir: 'out', amt: 200_000 }),
    ]
    expect(bankBalance(주거래, 'b1', rows)).toBe(1_300_000)
  })

  it('통장 이동은 보낸 쪽에서 빠지고 받은 쪽에 더해진다 — 한 줄로', () => {
    const rows = [row({ dir: 'move', amt: 300_000, bank: 'b1', to: 'b2' })]
    expect(bankBalance(주거래, 'b1', rows)).toBe(700_000)
    expect(bankBalance(운영, 'b2', rows)).toBe(300_000)
    // 회사 전체 돈은 그대로다
    expect(
      bankBalance(주거래, 'b1', rows) + bankBalance(운영, 'b2', rows),
    ).toBe(1_000_000)
  })

  it('날짜를 주면 그 날까지만 센다', () => {
    const rows = [
      row({ on: '2026-11-30', dir: 'in', amt: 100_000 }),
      row({ on: '2026-12-05', dir: 'in', amt: 500_000 }),
    ]
    expect(bankBalance(주거래, 'b1', rows, '2026-12-01')).toBe(1_100_000)
    expect(bankBalance(주거래, 'b1', rows)).toBe(1_600_000)
  })

  it('이월 시점 이전 거래는 안 센다 — 이월금액에 이미 들어 있다', () => {
    const b = { ...주거래, openOn: '2026-12-01' }
    const rows = [
      row({ on: '2026-11-20', dir: 'in', amt: 999_999 }),
      row({ on: '2026-12-02', dir: 'in', amt: 100_000 }),
    ]
    expect(bankBalance(b, 'b1', rows)).toBe(1_100_000)
  })

  it('날짜가 없는 줄은 잔액에 안 들어간다', () => {
    const rows = [row({ on: '', dir: 'in', amt: 500_000 })]
    expect(bankBalance(주거래, 'b1', rows)).toBe(1_000_000)
  })

  it('없는 통장은 0', () => {
    expect(bankBalance(undefined, 'nope', [])).toBe(0)
  })
})

describe('집계', () => {
  it('이동은 수입에도 지출에도 안 들어간다', () => {
    const rows = [
      row({ dir: 'in', amt: 100 }),
      row({ dir: 'out', amt: 50 }),
      row({ dir: 'move', amt: 900_000, to: 'b2' }),
    ]
    expect(sumLedger(rows)).toEqual({ inSum: 100, outSum: 50, moveN: 1 })
  })
})

describe('거르기', () => {
  const rows = [
    row({ id: '1', on: '2026-12-01', bank: 'b1', biz: '가. 경상운영' }),
    row({ id: '2', on: '2026-11-15', bank: 'b2', biz: '다. 예배운영' }),
    row({ id: '3', on: '2026-12-20', dir: 'move', bank: 'b1', to: 'b2' }),
  ]

  it('달로 거른다', () => {
    expect(filterLedger(rows, { month: '2026-12' }).map((r) => r.id)).toEqual([
      '3',
      '1',
    ])
  })

  it('통장으로 거를 때 이동의 받은 통장도 그 통장 줄이다', () => {
    expect(filterLedger(rows, { bank: 'b2' }).map((r) => r.id)).toEqual([
      '3',
      '2',
    ])
  })

  it('최근 거래가 위로 온다', () => {
    expect(filterLedger(rows, {}).map((r) => r.id)).toEqual(['3', '1', '2'])
  })

  it('달 목록은 최근 달이 먼저', () => {
    expect(ledgerMonths(rows)).toEqual(['2026-12', '2026-11'])
  })
})
