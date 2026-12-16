/* ERP가 스스로 만드는 장부 줄에 행사 코드가 붙는가.

   「세부 항목을 기준으로 합계와 손익을 관리」 — 2026-12-13 회의.
   코드가 안 붙으면 총괄에서 행사마다 따로 선 「사례비」가 쌓이고,
   그 행사 묶음 안에서는 지급액이 통째로 빠진다. 지난번에 바로
   이게 빠져 있었다.

   자료는 전부 지어낸 것이다 — 저장소가 공개다. */

import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { LedgerRow, MbEvent } from '../../types/db'

const puts: { col: string; id: string; body: Record<string, unknown> }[] = []

vi.mock('../../services/docs', () => ({
  put: (col: string, id: string, body: Record<string, unknown>) => {
    puts.push({ col, id, body })
    return Promise.resolve()
  },
  patch: () => Promise.resolve(),
  remove: () => Promise.resolve(),
  newId: (p: string) => p + '_1',
}))

const { markPaid } = await import('./actions')
const { addRcv } = await import('./rcv')

function ev(over: Partial<MbEvent> = {}): MbEvent {
  return { id: 'ev1', name: '성탄 공연', status: 'ceo', members: [], ...over }
}
const ledRow = () => puts.find((p) => p.col === 'ledger')?.body

beforeEach(() => {
  puts.length = 0
})

describe('지급완료가 만드는 장부 줄', () => {
  const opts = {
    on: '2026-12-20',
    bank: 'b1',
    withheld: false,
    uid: 'u1',
    ledger: new Map<string, LedgerRow>(),
  }

  it('행사 코드를 세부항목 앞에 붙인다', async () => {
    await markPaid(ev({ code: '261220_성탄' }), opts)
    expect(ledRow()?.item).toBe('261220_성탄_사례비')
  })

  it('코드가 없으면 항목만 적는다 — 밑줄만 붙이면 빈 행사가 생긴다', async () => {
    await markPaid(ev(), opts)
    expect(ledRow()?.item).toBe('사례비')
  })

  it('통장을 안 고르면 장부에 안 넣는다', async () => {
    await markPaid(ev({ code: '261220_성탄' }), { ...opts, bank: '' })
    expect(ledRow()).toBeUndefined()
  })
})

describe('받은 수입이 만드는 장부 줄', () => {
  it('여기에도 같은 코드가 붙는다', async () => {
    await addRcv(
      ev({ code: '261220_성탄' }),
      { on: '2026-12-05', amt: 2_000_000, bank: 'b1' },
      'u1',
      new Map(),
    )
    expect(ledRow()?.item).toBe('261220_성탄_행사 수입')
  })

  it('코드가 없으면 항목만', async () => {
    await addRcv(
      ev(),
      { on: '2026-12-05', amt: 2_000_000, bank: 'b1' },
      'u1',
      new Map(),
    )
    expect(ledRow()?.item).toBe('행사 수입')
  })
})
