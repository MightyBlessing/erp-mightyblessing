import { describe, it, expect } from 'vitest'
import { compute, type CalcEvent } from './compute'
// @ts-expect-error 옛 코드는 타입이 없다. 대조용으로만 쓴다.
import { legacyCompute } from './legacy-compute.js'

/* 옛 erp.html 과 새 코드가 같은 답을 내는지 본다.
   화면이 깨지면 바로 보이지만 금액이 틀리면 몇 달 뒤에 안다.
   그래서 눈으로 보는 대신 수천 가지를 돌려서 대조한다. */

/** 되풀이 가능한 난수. 테스트가 돌 때마다 다른 입력이면
 *  실패를 다시 만들어낼 수가 없다. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function randomEvent(r: () => number): CalcEvent {
  const n = Math.floor(r() * 9) // 0~8명. 0명짜리도 들어온다.
  const members = Array.from({ length: n }, () => {
    const pick = r()
    return {
      // 빈 값, 문자열, 숫자가 다 섞여 들어온다 — 실제 자료가 그렇다.
      days: pick < 0.2 ? '' : pick < 0.4 ? String(Math.floor(r() * 4)) : Math.floor(r() * 4),
      w: r() < 0.3,
      fix:
        r() < 0.15
          ? ''
          : r() < 0.3
            ? String(Math.floor(r() * 500000))
            : Math.floor(r() * 500000),
    }
  })
  return {
    mode: r() < 0.5 ? 'calc' : 'net',
    rev: Math.floor(r() * 20000000),
    opex: Math.floor(r() * 5000000),
    tax: Math.floor(r() * 1000000),
    net: Math.floor(r() * 10000000),
    rate: r() < 0.3 ? '' : Math.floor(r() * 300000),
    ratio: r() < 0.3 ? '' : Math.floor(r() * 100),
    cap: r() < 0.3 ? '' : Math.floor(r() * 600000),
    unit: r() < 0.2 ? '' : [1000, 10000, 100000][Math.floor(r() * 3)],
    members,
  }
}

describe('정산 계산 — 옛 코드와 대조', () => {
  it('무작위 5000건에서 모든 숫자가 똑같다', () => {
    const r = rng(20261208)
    for (let i = 0; i < 5000; i++) {
      const ev = randomEvent(r)
      const a = compute(ev)
      const b = legacyCompute(ev)
      expect(a, `입력 #${i}: ${JSON.stringify(ev)}`).toEqual(b)
    }
  })

  it('빈 행사도 터지지 않는다', () => {
    expect(compute({})).toEqual(legacyCompute({}))
    expect(compute({ members: [] })).toEqual(legacyCompute({ members: [] }))
  })
})

describe('정산 계산 — 규칙이 살아 있는지', () => {
  it('예산은 103.3%로 잡는다 — 3.3%는 회사가 낼 몫으로 떼어 둔다', () => {
    // 순익 1,000만 중 50%인 500만이 사례비 예산.
    const c = compute({ mode: 'net', net: 10_000_000, ratio: 50, members: [] })
    expect(c.fundBase).toBe(5_000_000)
    // 나눠 줄 수 있는 몫 = 예산 ÷ 1.033
    expect(c.payBudget).toBe(Math.round(5_000_000 / 1.033))
    expect(c.whBudget + c.payBudget).toBe(c.fundBase)
  })

  it('원천세는 사람마다 따로 내림한다 — 총액에 한 번 걸면 신고서와 어긋난다', () => {
    const ev: CalcEvent = {
      mode: 'net',
      net: 100_000_000,
      ratio: 100,
      rate: 0,
      members: [{ fix: 333_333 }, { fix: 333_333 }, { fix: 333_333 }],
    }
    const c = compute(ev)
    const one = Math.floor(333_333 * 0.03) + Math.floor(333_333 * 0.003)
    expect(c.whTotal).toBe(one * 3)
    // 총액에 한 번 걸었다면 이 값이 나왔을 것이다. 같으면 안 된다.
    const lump =
      Math.floor(999_999 * 0.03) + Math.floor(999_999 * 0.003)
    expect(c.whTotal).not.toBe(lump)
  })

  it('예산을 넘기면 한 명을 깎지 않고 다 같이 비율로 줄인다', () => {
    const ev: CalcEvent = {
      mode: 'net',
      net: 1_000_000,
      ratio: 100,
      rate: 0,
      unit: 10_000,
      members: [{ fix: 600_000 }, { fix: 300_000 }, { fix: 100_000 }],
    }
    const c = compute(ev)
    expect(c.scaled).toBe(true)
    // 줄어든 뒤에도 순서가 그대로다
    expect(c.alloc[0]).toBeGreaterThanOrEqual(c.alloc[1])
    expect(c.alloc[1]).toBeGreaterThanOrEqual(c.alloc[2])
    // 예산을 넘지 않는다
    expect(c.prepTotal).toBeLessThanOrEqual(c.pool)
    // 배분 단위로 떨어진다
    for (const v of c.alloc) expect(v % 10_000).toBe(0)
  })

  it('일급도 사례비 예산에서 나간다 — 예산 밖으로 새면 조용히 적자가 난다', () => {
    const base: CalcEvent = { mode: 'net', net: 2_000_000, ratio: 100, rate: 150_000 }
    const none = compute({ ...base, members: [] })
    const two = compute({ ...base, members: [{ days: 2 }] })
    expect(two.dayTotal).toBe(300_000)
    expect(two.pool).toBe(none.pool - 300_000)
  })
})
