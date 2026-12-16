import { describe, it, expect } from 'vitest'
import { progress, evTurn, payeeCount, type ProgressInput } from './progress'
import type { CalcEvent } from './compute'

/* 누가 승인해야 돈이 나가는지를 정하는 규칙들.
   여기가 느슨해지면 아무도 안 본 정산이 지급으로 넘어간다. */

const ACC_A = 'u-acc-a'
const ACC_B = 'u-acc-b'
const CEO = 'u-ceo'
const T1 = 'u-t1'
const T2 = 'u-t2'
const T3 = 'u-t3'

const roles: ProgressInput['roles'] = {
  [ACC_A]: 'accounting',
  [ACC_B]: 'accounting',
  [CEO]: 'ceo',
  [T1]: 'member',
  [T2]: 'member',
  [T3]: 'member',
}

/** 사람 n명이 각각 20만원씩 받는 정산 */
function ev(n: number, status = 'submitted'): CalcEvent & { id: string; status: string } {
  return {
    id: 'ev1',
    status,
    mode: 'net',
    net: 100_000_000,
    ratio: 100,
    rate: 0,
    members: Array.from({ length: n }, () => ({ fix: 200_000 })),
  }
}

function input(
  approvals: ProgressInput['approvals'],
  confirmUids: string[],
): ProgressInput {
  return { roles, approvals, confirmUids }
}

describe('지급 대상 세기', () => {
  it('0원인 사람은 지급 대상이 아니다', () => {
    const e: CalcEvent = {
      mode: 'net',
      net: 100_000_000,
      ratio: 100,
      rate: 0,
      members: [{ fix: 200_000 }, { fix: 0 }, { fix: '' }],
    }
    expect(payeeCount(e)).toBe(1)
  })
})

describe('회계 검토 — 언제나 2명 전원', () => {
  /* 「작은 건은 한 명만」 지름길이 있었다 (2026-12-08 ~ 12-10).
     정해진 순서는 회계 2명 검토라 없앴다. 눈 하나를 빼면 눈이
     둘일 때만 걸리는 실수는 작은 건에서 영영 안 걸린다. */
  it('지급 대상이 1명이어도 회계 1명으로는 안 넘어간다', () => {
    const e = ev(1)
    const p = progress(e, input([{ eventId: 'ev1', kind: 'accounting', uid: ACC_A }], []))
    expect(p.payees).toBe(1)
    expect(p.accNeed).toBe(2)
    expect(p.accDone).toBe(false)
  })

  it('사람 수가 몇이든 회계 2명이 다 봐야 넘어간다', () => {
    for (const n of [1, 2, 3, 4, 10]) {
      const e = ev(n)
      const one = progress(e, input([{ eventId: 'ev1', kind: 'accounting', uid: ACC_A }], []))
      expect(one.accNeed).toBe(2)
      expect(one.accDone).toBe(false)

      const both = progress(
        e,
        input(
          [
            { eventId: 'ev1', kind: 'accounting', uid: ACC_A },
            { eventId: 'ev1', kind: 'accounting', uid: ACC_B },
          ],
          [],
        ),
      )
      expect(both.accDone).toBe(true)
    }
  })

  it('회계가 한 명도 없으면 승인된 것으로 치지 않는다', () => {
    const p = progress(ev(2), { roles: { [CEO]: 'ceo' }, approvals: [], confirmUids: [] })
    expect(p.accDone).toBe(false)
  })
})

describe('팀원 확인 — 과반', () => {
  it('3명 중 2명이면 넘어간다', () => {
    const e = ev(3)
    const p = progress(
      e,
      input([{ eventId: 'ev1', kind: 'confirm', uid: T1 }, { eventId: 'ev1', kind: 'confirm', uid: T2 }], [T1, T2, T3]),
    )
    expect(p.confirmNeed).toBe(2)
    expect(p.confirmDone).toBe(true)
    // 넘어가도 안 누른 사람 이름은 남는다
    expect(p.missConf).toEqual([T3])
  })

  it('3명 중 1명이면 아직이다', () => {
    const p = progress(
      ev(3),
      input([{ eventId: 'ev1', kind: 'confirm', uid: T1 }], [T1, T2, T3]),
    )
    expect(p.confirmDone).toBe(false)
  })

  it('2명 중 1명이면 과반이다', () => {
    const p = progress(
      ev(2),
      input([{ eventId: 'ev1', kind: 'confirm', uid: T1 }], [T1, T2]),
    )
    expect(p.confirmNeed).toBe(2)
    expect(p.confirmDone).toBe(false)
  })

  it('계정이 연결된 사람이 없으면 확인을 기다리지 않는다', () => {
    const p = progress(ev(2), input([], []))
    expect(p.confirmNeed).toBe(0)
    expect(p.confirmDone).toBe(true)
    // 다만 계정 없는 사람이 몇 명인지는 세어 둔다
    expect(p.noAcct).toBe(2)
  })
})

describe('차례 — 지금 누가 들고 있나', () => {
  const need = [T1, T2, T3]

  it('아무도 안 했으면 회계 차례다', () => {
    expect(evTurn(ev(5), input([], need))).toEqual([ACC_A, ACC_B])
  })

  it('회계가 끝나면 대표가 아니라 아직 금액을 못 본 팀원 차례다', () => {
    const appr: ProgressInput['approvals'] = [
      { eventId: 'ev1', kind: 'accounting', uid: ACC_A },
      { eventId: 'ev1', kind: 'accounting', uid: ACC_B },
    ]
    expect(evTurn(ev(5), input(appr, need))).toEqual(need)
  })

  it('팀원 과반이 끝나면 대표 차례다', () => {
    const appr: ProgressInput['approvals'] = [
      { eventId: 'ev1', kind: 'accounting', uid: ACC_A },
      { eventId: 'ev1', kind: 'accounting', uid: ACC_B },
      { eventId: 'ev1', kind: 'confirm', uid: T1 },
      { eventId: 'ev1', kind: 'confirm', uid: T2 },
    ]
    expect(evTurn(ev(5), input(appr, need))).toEqual([CEO])
  })

  it('대표까지 끝나도 돈이 안 나갔으면 회계 차례로 남는다', () => {
    const appr: ProgressInput['approvals'] = [
      { eventId: 'ev1', kind: 'accounting', uid: ACC_A },
      { eventId: 'ev1', kind: 'accounting', uid: ACC_B },
      { eventId: 'ev1', kind: 'confirm', uid: T1 },
      { eventId: 'ev1', kind: 'confirm', uid: T2 },
      { eventId: 'ev1', kind: 'ceo', uid: CEO },
    ]
    const p = progress(ev(5), input(appr, need))
    expect(p.status).toBe('approved')
    // 여기서 null 을 주면 알림도 독촉도 멈추고 며칠이 간다
    expect(evTurn(ev(5), input(appr, need))).toEqual([ACC_A, ACC_B])
  })

  it('지급이 끝나면 차례가 없다', () => {
    expect(evTurn(ev(5, 'paid'), input([], need))).toBeNull()
  })

  it('작성중이면 차례가 없다', () => {
    expect(evTurn(ev(5, 'draft'), input([], need))).toBeNull()
  })
})

describe('지급 기록이 대표 결재로 세어지면 안 된다', () => {
  it("지급은 kind가 'paid' 다 — 'ceo' 면 결재 한 줄이 조용히 빈다", () => {
    const acc: ProgressInput['approvals'] = [
      { eventId: 'ev1', kind: 'accounting', uid: ACC_A },
      { eventId: 'ev1', kind: 'accounting', uid: ACC_B },
      // 회계가 지급을 눌러서 남은 기록
      { eventId: 'ev1', kind: 'paid', uid: ACC_A },
    ]
    const p = progress(ev(5), input(acc, []))
    // 대표는 아직 아무것도 안 눌렀다
    expect(p.ceoDone).toBe(false)
    expect(p.status).toBe('submitted')
  })
})

/* 돌려보내기는 정상 흐름이다. 아무도 잘못하지 않아도 여기가 틀리면
   회계가 바뀐 숫자를 보기 전에 팀원 확인이 열린다. */
describe('돌려보냈다 다시 올린 정산', () => {
  const A1 = '2026-12-01T02:00:00.000Z'
  const C1 = '2026-12-01T03:00:00.000Z'
  const REJ = '2026-12-02T01:00:00.000Z'
  /* 올린 기록은 행사·종류·사람으로 한 줄이라, 다시 올리면
     줄이 늘지 않고 시각만 새로 적힌다. */
  const R2 = '2026-12-03T01:00:00.000Z'
  const A2 = '2026-12-03T04:00:00.000Z'

  const lastRound: ProgressInput['approvals'] = [
    { eventId: 'ev1', kind: 'accounting', uid: ACC_A, at: A1 },
    { eventId: 'ev1', kind: 'accounting', uid: ACC_B, at: A1 },
    { eventId: 'ev1', kind: 'confirm', uid: T1, at: C1 },
    { eventId: 'ev1', kind: 'confirm', uid: T2, at: C1 },
    { eventId: 'ev1', kind: 'reject', uid: ACC_A, at: REJ },
  ]

  it('지난 회차 회계 승인은 다시 올려도 안 세어진다', () => {
    const p = progress(
      ev(3),
      input([...lastRound, { eventId: 'ev1', kind: 'submit', uid: T1, at: R2 }], [
        T1,
        T2,
        T3,
      ]),
    )
    expect(p.okAcc).toEqual([])
    expect(p.accDone).toBe(false)
  })

  it('지난 회차 팀원 확인도 다시 눌러야 한다', () => {
    const p = progress(
      ev(3),
      input([...lastRound, { eventId: 'ev1', kind: 'submit', uid: T1, at: R2 }], [
        T1,
        T2,
        T3,
      ]),
    )
    expect(p.okConf).toEqual([])
    expect(p.missConf).toEqual([T1, T2, T3])
    expect(p.confirmDone).toBe(false)
  })

  it('다시 올린 뒤에 찍은 도장은 센다', () => {
    const p = progress(
      ev(3),
      input(
        [
          ...lastRound,
          { eventId: 'ev1', kind: 'submit', uid: T1, at: R2 },
          { eventId: 'ev1', kind: 'accounting', uid: ACC_A, at: A2 },
          { eventId: 'ev1', kind: 'accounting', uid: ACC_B, at: A2 },
        ],
        [T1, T2, T3],
      ),
    )
    expect(p.accDone).toBe(true)
  })

  /* 올린 기록이 없던 시절의 정산을 뒷걸음질시키면, 이미 받은 승인이
     없는 기록 때문에 사라진다. 가를 선이 없으면 전부 센다. */
  it('올린 기록이 없는 옛 정산은 전부 센다', () => {
    const p = progress(ev(3), input(lastRound, [T1, T2, T3]))
    expect(p.accDone).toBe(true)
    expect(p.okConf).toEqual([T1, T2])
  })
})

describe('결재 직후 알림 대상', () => {
  for (const approvalRound of [undefined, 'AWS']) {
    it(approvalRound ? '서버 회차를 기준으로 팀원과 대표를 호출한다' : '이관 후 마지막 상신 이후의 승인만 센다', () => {
      const event = { ...ev(1), approvalRound }
      const input: ProgressInput = {
        roles, confirmUids: [T1],
        approvals: [
          { eventId: 'ev1', uid: CEO, kind: 'ceo', at: '2026-12-01', round: 'old' },
          { eventId: 'ev1', uid: CEO, kind: 'submit', at: '2026-12-10', round: approvalRound },
          { eventId: 'ev1', uid: ACC_A, kind: 'accounting', at: '2026-12-11', round: approvalRound },
          { eventId: 'ev1', uid: ACC_B, kind: 'accounting', at: '2026-12-12', round: approvalRound },
        ],
      }
      expect(evTurn(event, input)).toEqual([T1])
      input.approvals.push({ eventId: 'ev1', uid: T1, kind: 'confirm', at: '2026-12-13', round: approvalRound })
      expect(evTurn(event, input)).toEqual([CEO])
    })
  }
})
