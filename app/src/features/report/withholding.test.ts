import { describe, it, expect } from 'vitest'
import { whRows, whPeople, whDue, taxOf } from './withholding'
import type { MbEvent } from '../../types/db'

const paidOnOf = (ev: MbEvent) => String(ev.paidOn ?? '')
const personName = (pid: string) => ({ p1: '김철수', p2: '이영희' })[pid] ?? ''

function ev(p: Partial<MbEvent>): MbEvent {
  return {
    id: 'e1',
    name: '에버랜드',
    status: 'paid',
    paidOn: '2026-12-05',
    mode: 'net',
    net: 100_000_000,
    ratio: 100,
    rate: 0,
    members: [],
    ...p,
  } as MbEvent
}

describe('그 달에 이체된 사례비만', () => {
  it('지급 완료된 행사만 센다', () => {
    const evs = [
      ev({ id: 'a', members: [{ pid: 'p1', n: '김철수', fix: 200_000 }] }),
      ev({ id: 'b', status: 'submitted', members: [{ pid: 'p2', n: '이영희', fix: 200_000 }] }),
    ] as MbEvent[]
    const rows = whRows(evs, '2026-12', paidOnOf, personName)
    expect(rows.map((r) => r.evId)).toEqual(['a'])
  })

  it('다른 달은 안 센다 — 월말·월초가 어긋나면 신고가 틀린다', () => {
    const evs = [
      ev({ id: 'a', paidOn: '2026-11-30', members: [{ pid: 'p1', n: '김', fix: 1 }] }),
      ev({ id: 'b', paidOn: '2026-12-01', members: [{ pid: 'p1', n: '김', fix: 1 }] }),
    ] as MbEvent[]
    expect(whRows(evs, '2026-12', paidOnOf, personName).map((r) => r.evId)).toEqual(['b'])
    expect(whRows(evs, '2026-11', paidOnOf, personName).map((r) => r.evId)).toEqual(['a'])
  })

  it('0원 받은 사람은 명세서에 안 올린다', () => {
    const evs = [
      ev({
        members: [
          { pid: 'p1', n: '김', fix: 200_000 },
          { pid: 'p2', n: '이', fix: 0 },
        ],
      }),
    ] as MbEvent[]
    expect(whRows(evs, '2026-12', paidOnOf, personName).map((r) => r.pid)).toEqual(['p1'])
  })
})

describe('한 사람으로 모은다', () => {
  it('한 달에 행사를 여러 번 뛰면 한 줄로 합친다', () => {
    const evs = [
      ev({ id: 'a', name: '에버랜드', members: [{ pid: 'p1', n: '김', fix: 200_000 }] }),
      ev({ id: 'b', name: '롯데월드', members: [{ pid: 'p1', n: '김', fix: 300_000 }] }),
    ] as MbEvent[]
    const ppl = whPeople(whRows(evs, '2026-12', paidOnOf, personName))
    expect(ppl).toHaveLength(1)
    expect(ppl[0].amount).toBe(500_000)
    expect(ppl[0].n).toBe(2)
    expect(ppl[0].evList.sort()).toEqual(['롯데월드', '에버랜드'])
  })

  it('세금은 그 달 합계에 한 번 건다 — 건마다 걸면 내림이 여러 번 일어나 신고액이 줄어든다', () => {
    const evs = [
      // 10만 20원씩 두 번. 한 건에 3,000.6원이라 건마다 내리면
      // 0.6원씩 두 번 버려져서 신고액이 1원 줄어든다.
      ev({ id: 'a', members: [{ pid: 'p1', n: '김', fix: 100_020 }] }),
      ev({ id: 'b', members: [{ pid: 'p1', n: '김', fix: 100_020 }] }),
    ] as MbEvent[]
    const ppl = whPeople(whRows(evs, '2026-12', paidOnOf, personName))
    expect(ppl[0].amount).toBe(200_040)
    expect(ppl[0].incCalc).toBe(6_001) // 200,040 × 3% = 6,001.2 → 6,001
    // 건마다 걸었다면 6,000 이 됐을 것이다
    expect(taxOf(100_020).inc * 2).toBe(6_000)
    expect(ppl[0].incCalc).not.toBe(taxOf(100_020).inc * 2)
  })

  it('계정 없는 사람은 이름으로 묶는다', () => {
    const evs = [
      ev({ id: 'a', members: [{ n: '박무명', fix: 100_000 }] }),
      ev({ id: 'b', members: [{ n: '박무명', fix: 100_000 }] }),
    ] as MbEvent[]
    const ppl = whPeople(whRows(evs, '2026-12', paidOnOf, personName))
    expect(ppl).toHaveLength(1)
    expect(ppl[0].key).toBe('n:박무명')
    expect(ppl[0].amount).toBe(200_000)
  })
})

describe('손으로 고친 세금', () => {
  it('고치면 그 값을 쓰고 고쳤다고 표시한다', () => {
    const evs = [ev({ members: [{ pid: 'p1', n: '김', fix: 200_000 }] })] as MbEvent[]
    const rows = whRows(evs, '2026-12', paidOnOf, personName)
    const ppl = whPeople(rows, { 'p:p1': { inc: 5_000 } })
    expect(ppl[0].inc).toBe(5_000)
    expect(ppl[0].incCalc).toBe(taxOf(200_000).inc)
    expect(ppl[0].fixed).toBe(true)
  })

  it('0으로 고치는 것도 고친 것이다 — 빈 값과 다르다', () => {
    const evs = [ev({ members: [{ pid: 'p1', n: '김', fix: 200_000 }] })] as MbEvent[]
    const ppl = whPeople(whRows(evs, '2026-12', paidOnOf, personName), {
      'p:p1': { inc: 0, loc: 0 },
    })
    expect(ppl[0].inc).toBe(0)
    expect(ppl[0].fixed).toBe(true)
  })
})

describe('신고 기한', () => {
  it('지급한 달의 다음 달 10일', () => {
    expect(whDue('2026-12')).toBe('2027-01-10')
    expect(whDue('2026-01')).toBe('2026-02-10')
    expect(whDue('2026-11')).toBe('2026-12-10')
  })
})

describe('일급은 등급마다 단가가 다르다', () => {
  /* 정상 15만 · 부분 10만 · 예외 5만 (2026-12-11 규정안).
     모든 날을 정상으로 치면 실제로 이체한 적 없는 금액을
     국세청에 신고하게 된다 — 고치기 가장 급했던 자리다. */
  const graded = (members: MbEvent['members']) =>
    ev({
      net: 10_000_000,
      ratio: 100,
      rate: 150_000,
      rate2: 100_000,
      rate3: 50_000,
      members,
    })

  it('부분·예외가 섞이면 등급별 단가로 합산한다', () => {
    const evs = [
      graded([{ pid: 'p1', n: '김', days: 1, d2: 1, d3: 1 }]),
    ] as MbEvent[]
    const rows = whRows(evs, '2026-12', paidOnOf, personName)
    /* 15만 + 10만 + 5만 = 30만.
       3일 × 15만으로 세면 45만 — 15만 원을 더 신고하게 된다. */
    expect(rows[0].amount).toBe(300_000)
    expect(rows[0].amount).not.toBe(3 * 150_000)
  })

  it('예외적 지원만 나온 사람도 그 단가로 올라간다', () => {
    const evs = [graded([{ pid: 'p2', n: '이', d3: 2 }])] as MbEvent[]
    const rows = whRows(evs, '2026-12', paidOnOf, personName)
    expect(rows[0].amount).toBe(100_000)
  })

  it('준비 사례비는 등급별 일급 위에 더한다', () => {
    const evs = [
      graded([
        { pid: 'p1', n: '김', days: 1, d2: 1, d3: 1, fix: 100_000 },
        { pid: 'p2', n: '이', d2: 2 },
      ]),
    ] as MbEvent[]
    const rows = whRows(evs, '2026-12', paidOnOf, personName)
    const by = Object.fromEntries(rows.map((r) => [r.pid, r.amount]))
    expect(by.p1).toBe(400_000)
    expect(by.p2).toBe(200_000)
  })

  it('세금도 등급별 일급 기준으로 나온다', () => {
    const evs = [
      graded([{ pid: 'p1', n: '김', days: 1, d2: 1, d3: 1 }]),
    ] as MbEvent[]
    const ppl = whPeople(whRows(evs, '2026-12', paidOnOf, personName))
    expect(ppl[0].amount).toBe(300_000)
    expect(ppl[0].incCalc).toBe(taxOf(300_000).inc)
    /* 45만으로 셌다면 소득세가 4,500원 더 나갔다. */
    expect(ppl[0].incCalc).not.toBe(taxOf(450_000).inc)
  })
})
