import { describe, expect, it } from 'vitest'
import { blankEvent, canDeleteEvent, ledgerTies } from './event'
import { compute } from './compute'
import type { LedgerRow, MbEvent } from '../../types/db'

function ev(over: Partial<MbEvent> = {}): MbEvent {
  return { id: 'ev1', name: '행사', status: 'draft', members: [], ...over }
}

const led = (over: Partial<LedgerRow>): LedgerRow => ({
  id: 'l1',
  on: '2026-12-01',
  dir: 'out',
  amt: 10_000,
  bank: 'b1',
  ...over,
})

describe('새 행사', () => {
  it('계산 기준값을 들고 시작한다', () => {
    /* 비워 두면 compute 가 기본값으로 메우는데, 그 기본값이 화면에는
       안 보인다. 「일급이 얼마로 잡혀 있나」를 아무도 모르게 된다. */
    const b = blankEvent('u1')
    expect(b.rate).toBe(150_000)
    expect(b.ratio).toBe(50)
    expect(b.cap).toBe(300_000)
    expect(b.unit).toBe(10_000)
  })

  it('작성중으로 시작한다', () => {
    expect(blankEvent('u1').status).toBe('draft')
  })

  it('만든 사람을 남긴다', () => {
    expect(blankEvent('u7').createdBy).toBe('u7')
  })

  it('갓 만든 행사는 계산이 0 으로 떨어진다', () => {
    /* 열자마자 NaN 이 뜨면 아무도 못 믿는다. */
    const c = compute({ ...blankEvent('u1') })
    expect(c.net).toBe(0)
    expect(c.payTotal).toBe(0)
    expect(Number.isNaN(c.pool)).toBe(false)
  })
})

describe('행사 지우기', () => {
  it('장부에 오간 돈이 없으면 지울 수 있다', () => {
    expect(canDeleteEvent(ev(), [])).toBeNull()
  })

  it('장부에 이 행사로 오간 돈이 있으면 못 지운다', () => {
    /* 행사만 지우면 그 줄들은 통장 잔액에는 남은 채 행사별 수지에서만
       사라진다. 돈은 움직였는데 어디에 쓴 돈인지 알 수 없게 된다. */
    const bad = canDeleteEvent(ev(), [led({ ev: 'ev1' })])
    expect(bad).toContain('1건')
  })

  it('다른 행사 줄은 안 센다', () => {
    expect(canDeleteEvent(ev(), [led({ ev: 'ev2' })])).toBeNull()
  })

  it('결재가 돌기 시작했으면 못 지운다', () => {
    expect(canDeleteEvent(ev({ status: 'submitted' }), [])).toBeTruthy()
  })

  it('지급이 끝난 행사는 못 지운다', () => {
    expect(canDeleteEvent(ev({ status: 'paid' }), [])).toBeTruthy()
  })

  it('몇 건인지 센다', () => {
    const rows = [led({ ev: 'ev1' }), led({ id: 'l2', ev: 'ev1' }), led({ id: 'l3' })]
    expect(ledgerTies('ev1', rows)).toBe(2)
  })
})
