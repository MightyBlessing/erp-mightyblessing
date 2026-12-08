import { describe, expect, it } from 'vitest'
import { checkRcv, rcvSrc } from './rcv'
import { rcvList, rcvTotal, revPlanned, rcvDue } from '../acct/evpl'
import type { MbEvent } from '../../types/db'

function ev(over: Partial<MbEvent> = {}): MbEvent {
  return {
    id: 'ev1',
    name: '에버랜드',
    status: 'draft',
    members: [],
    ...over,
  }
}

describe('넣기 전에 막는 것', () => {
  it('날짜가 없으면 안 받는다', () => {
    /* 날짜 없는 수입이 들어가면 어느 달 장부에 들어갈지 알 수 없다. */
    expect(checkRcv({ on: '', amt: 100 })).toBe('받은 날짜를 넣어주세요')
  })

  it('날짜 모양이 틀리면 안 받는다', () => {
    expect(checkRcv({ on: '2026-12', amt: 100 })).toBeTruthy()
  })

  it('금액이 0이면 안 받는다', () => {
    expect(checkRcv({ on: '2026-12-01', amt: 0 })).toBe('받은 금액을 넣어주세요')
  })

  it('음수도 안 받는다', () => {
    expect(checkRcv({ on: '2026-12-01', amt: -5000 })).toBeTruthy()
  })

  it('제대로 적었으면 통과', () => {
    expect(checkRcv({ on: '2026-12-01', amt: 2_000_000 })).toBeNull()
  })
})

describe('장부 줄 이름표', () => {
  it('행사와 수입 줄을 같이 가리킨다', () => {
    /* 이 이름표로 장부 줄을 다시 찾는다. 모양이 바뀌면 예전에 넣은
       수입을 지울 때 장부 줄이 안 지워지고 남는다. */
    expect(rcvSrc('ev1', 'r3')).toBe('rev:ev1:r3')
  })
})

describe('받기로 한 돈과 들어온 돈', () => {
  const E = ev({
    mode: 'calc',
    rev: 4_000_000,
    rcvs: [
      { id: 'r2', on: '2026-12-05', amt: 1_000_000 },
      { id: 'r1', on: '2026-11-20', amt: 2_000_000 },
    ],
  })

  it('받은 날 순으로 준다', () => {
    /* 적은 순서가 아니라 들어온 순서로 봐야 「계약금 → 잔금」이 말이 된다. */
    expect(rcvList(E).map((r) => r.id)).toEqual(['r1', 'r2'])
  })

  it('합계는 들어온 것만 센다', () => {
    expect(rcvTotal(E)).toBe(3_000_000)
  })

  it('미수금은 받기로 한 것에서 들어온 것을 뺀다', () => {
    expect(rcvDue(E)).toBe(1_000_000)
  })

  it('더 들어왔으면 음수로 나온다', () => {
    /* 0 으로 깎으면 더 들어온 걸 아무도 모른다. 금액을 잘못 적었거나
       딴 행사 돈이 들어온 것일 수 있다. */
    const over = ev({ mode: 'calc', rev: 1_000_000, rcvs: [{ id: 'r1', on: '2026-12-01', amt: 1_500_000 }] })
    expect(rcvDue(over)).toBe(-500_000)
  })

  it('잔여액을 직접 적는 방식이면 미수금을 안 센다', () => {
    /* 받기로 한 돈이 얼마인지 알 수가 없다. 0 으로 두고 안 보여준다. */
    const direct = ev({ mode: 'direct', net: 3_000_000, rcvs: [{ id: 'r1', on: '2026-12-01', amt: 10_000 }] })
    expect(revPlanned(direct)).toBe(0)
    expect(rcvDue(direct)).toBe(0)
  })

  it('아직 아무것도 안 들어왔으면 받기로 한 돈이 그대로 미수금', () => {
    expect(rcvDue(ev({ mode: 'calc', rev: 4_000_000 }))).toBe(4_000_000)
  })
})
