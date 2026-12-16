import { describe, it, expect } from 'vitest'
import {
  bankBalance,
  filterLedger,
  sumLedger,
  ledgerMonths,
  sortRows,
  groupOf,
  NO_BIZ_LABEL,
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

/* 장부를 보는 차례. 자료는 전부 지어낸 것이다 — 저장소가 공개다. */
describe('보는 차례', () => {
  const rows = [
    row({ id: 'a', on: '2026-03-02', biz: '나. 컨테이너', item: '월세', amt: 500_000 }),
    row({ id: 'b', on: '2026-01-05', biz: '가. 운영비', item: '식비', amt: 30_000 }),
    row({ id: 'c', on: '2026-12-20', biz: '가. 운영비', item: '간식비', amt: 9_000_000 }),
    row({ id: 'd', on: '2026-07-07', biz: '', item: '', amt: 100_000 }),
    row({ id: 'e', on: '2026-01-09', biz: '가. 운영비', item: '식비', amt: 7_000 }),
  ]
  const ids = (s: Parameters<typeof sortRows>[1]) =>
    sortRows(rows, s).map((r) => r.id)

  it('새것부터가 기본이다', () => {
    expect(ids('new')).toEqual(['c', 'd', 'a', 'e', 'b'])
    expect(sortRows(rows).map((r) => r.id)).toEqual(ids('new'))
  })

  it('오래된 것부터는 그 뒤집기다', () => {
    expect(ids('old')).toEqual([...ids('new')].reverse())
  })

  it('금액 큰 것부터', () => {
    expect(ids('amt')).toEqual(['c', 'a', 'd', 'b', 'e'])
  })

  it('사업 → 항목 → 날짜순으로 모은다', () => {
    /* 가.운영비의 간식비가 식비보다 앞이고, 식비 둘은 날짜 오름차순. */
    expect(ids('biz')).toEqual(['c', 'b', 'e', 'a', 'd'])
  })

  it('사업이 빈 줄은 맨 밑이다 — 위에 섞이면 눈이 멈춘다', () => {
    expect(ids('biz').at(-1)).toBe('d')
  })

  it('통장 이동은 사업 사이에 끼지 않고 맨 밑으로 모인다', () => {
    /* 운영 장부의 이동 줄에는 사업이 「가. 운영비」로 적혀 있었다.
       biz 로만 세웠더니 운영비 사이사이에 끼어 머리글이 일곱 번
       갈렸다 (2026-12-14, 운영에서 잡음). */
    const r2 = [
      row({ id: 'm1', dir: 'move', biz: '가. 운영비', on: '2026-01-02' }),
      row({ id: 'o1', biz: '가. 운영비', item: '식비', on: '2026-01-01' }),
      row({ id: 'm2', dir: 'move', biz: '가. 운영비', on: '2026-01-03' }),
      row({ id: 'o2', biz: '가. 운영비', item: '식비', on: '2026-01-04' }),
      row({ id: 'n1', biz: '', item: '', on: '2026-01-05' }),
    ]
    expect(sortRows(r2, 'biz').map((r) => r.id)).toEqual([
      'o1',
      'o2',
      'n1',
      'm1',
      'm2',
    ])
  })

  it('원래 배열을 건드리지 않는다', () => {
    const before = rows.map((r) => r.id)
    sortRows(rows, 'amt')
    expect(rows.map((r) => r.id)).toEqual(before)
  })
})

describe('머리글로 끊기', () => {
  it('날짜순이면 달로 끊는다', () => {
    expect(groupOf(row({ on: '2026-03-02' }), 'new')).toBe('2026년 3월')
    expect(groupOf(row({ on: '2026-12-20' }), 'old')).toBe('2026년 12월')
  })

  it('사업순이면 사업으로 끊는다', () => {
    expect(groupOf(row({ biz: '가. 운영비' }), 'biz')).toBe('가. 운영비')
    expect(groupOf(row({ biz: '' }), 'biz')).toBe(NO_BIZ_LABEL)
  })

  it('통장 이동은 제 머리글을 갖는다 — 칸에 적힌 말과 맞춘다', () => {
    expect(groupOf(row({ dir: 'move', biz: '' }), 'biz')).toBe('통장 이동')
  })

  it('금액순에는 머리글을 안 붙인다 — 끊을 자리가 없다', () => {
    expect(groupOf(row({}), 'amt')).toBe('')
  })

  it('날짜가 없으면 그렇게 적는다', () => {
    expect(groupOf(row({ on: '' }), 'new')).toBe('날짜 없음')
  })
})

describe('거르기와 차례를 같이 쓴다', () => {
  it('거른 뒤에도 고른 차례를 지킨다', () => {
    const rows = [
      row({ id: 'a', on: '2026-01-05', biz: '가. 운영비', amt: 10 }),
      row({ id: 'b', on: '2026-02-05', biz: '가. 운영비', amt: 99 }),
      row({ id: 'c', on: '2026-02-06', biz: '나. 컨테이너', amt: 50 }),
    ]
    const got = filterLedger(rows, { biz: '가. 운영비', sort: 'old' })
    expect(got.map((r) => r.id)).toEqual(['a', 'b'])
  })
})
