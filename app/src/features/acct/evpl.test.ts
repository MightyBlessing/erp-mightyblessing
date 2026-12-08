import { describe, it, expect } from 'vitest'
import { eventLedger, evPlRows, rcvDue, rcvTotal, revPlanned } from './evpl'
import type { LedRowFull } from './ledger'
import type { MbEvent } from '../../types/db'

function row(p: Partial<LedRowFull>): LedRowFull {
  return { id: 'x', on: '2026-12-01', dir: 'out', amt: 0, bank: 'b1', ...p }
}

const base = { id: 'e1', name: '에버랜드', status: 'paid', members: [] } as MbEvent

describe('행사별 수지', () => {
  it('그 행사로 매달린 줄만 센다', () => {
    const led = [
      row({ id: '1', ev: 'e1', dir: 'in', amt: 3_000_000 }),
      row({ id: '2', ev: 'e1', dir: 'out', amt: 500_000, item: '사례비' }),
      row({ id: '3', ev: 'e2', dir: 'out', amt: 999_999 }),
      row({ id: '4', dir: 'out', amt: 777 }),
    ]
    const g = eventLedger('e1', led)
    expect(g.inn).toBe(3_000_000)
    expect(g.out).toBe(500_000)
    expect(g.bal).toBe(2_500_000)
    expect(g.n).toBe(2)
  })

  it('통장 이동은 행사 돈이 아니다', () => {
    const led = [row({ ev: 'e1', dir: 'move', amt: 1_000_000, to: 'b2' })]
    const g = eventLedger('e1', led)
    expect(g.inn).toBe(0)
    expect(g.out).toBe(0)
    expect(g.n).toBe(0)
  })

  it('사례비와 그 밖의 지출을 갈라 센다', () => {
    const led = [
      row({ ev: 'e1', dir: 'out', amt: 500_000, item: '사례비' }),
      row({ ev: 'e1', dir: 'out', amt: 120_000, item: '대절버스' }),
    ]
    const g = eventLedger('e1', led)
    expect(g.fee).toBe(500_000)
    expect(g.other).toBe(120_000)
  })
})

describe('미수금', () => {
  it('받기로 한 돈에서 들어온 돈을 뺀다', () => {
    const ev = {
      ...base,
      mode: 'calc',
      rev: 3_000_000,
      rcvs: [{ id: 'r1', on: '2026-12-01', amt: 1_000_000 }],
    }
    expect(revPlanned(ev)).toBe(3_000_000)
    expect(rcvTotal(ev)).toBe(1_000_000)
    expect(rcvDue(ev)).toBe(2_000_000)
  })

  it('순익을 직접 적는 방식이면 미수금을 알 수 없으니 0', () => {
    const ev = { ...base, mode: 'net', net: 500_000, rev: 9_999_999 }
    expect(revPlanned(ev)).toBe(0)
    expect(rcvDue(ev)).toBe(0)
  })

  it('더 들어오면 음수가 된다 — 숨기지 않는다', () => {
    const ev = {
      ...base,
      mode: 'calc',
      rev: 1_000_000,
      rcvs: [{ id: 'r1', on: '2026-12-01', amt: 1_500_000 }],
    }
    expect(rcvDue(ev)).toBe(-500_000)
  })
})

describe('목록에 올릴 행사 고르기', () => {
  it('장부에 줄도 없고 받기로 한 돈도 없으면 안 올린다', () => {
    const evs = [
      { ...base, id: 'e1', mode: 'net' },
      { ...base, id: 'e2', mode: 'calc', rev: 1_000_000 },
    ]
    const led = [row({ ev: 'e1', dir: 'out', amt: 1 })]
    const got = evPlRows(evs, led).map((g) => g.ev.id)
    expect(got.sort()).toEqual(['e1', 'e2'])

    const none = evPlRows([{ ...base, id: 'e3', mode: 'net' }], [])
    expect(none).toEqual([])
  })
})
