import { describe, it, expect } from 'vitest'
import { compute, memberWh, type CalcEvent, type CalcMember } from './compute'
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
      /* 등급별 일수도 섞어 넣는다. 안 넣으면 새 길이 대조에서 빠진다. */
      d2: r() < 0.3 ? '' : Math.floor(r() * 3),
      d3: r() < 0.3 ? '' : Math.floor(r() * 3),
      w: r() < 0.3,
      fix:
        r() < 0.15
          ? ''
          : r() < 0.3
            ? String(Math.floor(r() * 500000))
            : Math.floor(r() * 500000),
      /* 원천세를 끈 사람도 섞어 넣는다. 안 넣으면 새로 생긴 길이
         대조에서 통째로 빠진다 — 지금까지 그런 일이 있었다. */
      ...(r() < 0.25 ? { nowh: true } : {}),
    }
  })
  return {
    mode: r() < 0.5 ? 'calc' : 'net',
    rev: Math.floor(r() * 20000000),
    opex: Math.floor(r() * 5000000),
    tax: Math.floor(r() * 1000000),
    net: Math.floor(r() * 10000000),
    rate: r() < 0.3 ? '' : Math.floor(r() * 300000),
    rate2: r() < 0.3 ? '' : Math.floor(r() * 200000),
    rate3: r() < 0.3 ? '' : Math.floor(r() * 100000),
    ratio: r() < 0.3 ? '' : Math.floor(r() * 100),
    cap: r() < 0.3 ? '' : Math.floor(r() * 600000),
    unit: r() < 0.2 ? '' : [1000, 10000, 100000][Math.floor(r() * 3)],
    members,
  }
}

/* dayOver 는 옛 코드에 없던 칸이다. 넘은 금액을 버리지 않고 들고 가는
   것뿐이라 기존 숫자는 하나도 안 바뀐다 — 대조에서는 빼고 본다.
   아래 「넘은 금액」 묶음이 이 값을 따로 검사한다. */
function sameShape(ev: Parameters<typeof compute>[0]) {
  const { dayOver: _drop, ...rest } = compute(ev)
  void _drop
  return rest
}

describe('정산 계산 — 옛 코드와 대조', () => {
  it('무작위 5000건에서 모든 숫자가 똑같다', () => {
    const r = rng(20261208)
    for (let i = 0; i < 5000; i++) {
      const ev = randomEvent(r)
      const a = sameShape(ev)
      const b = legacyCompute(ev)
      expect(a, `입력 #${i}: ${JSON.stringify(ev)}`).toEqual(b)
    }
  })

  it('빈 행사도 터지지 않는다', () => {
    expect(sameShape({})).toEqual(legacyCompute({}))
    expect(sameShape({ members: [] })).toEqual(legacyCompute({ members: [] }))
  })
})

/* 「실제로는 적자인데 화면은 흑자였다」가 compute.ts 주석의 경고다.
   0 으로 자르기만 하면 그 일이 그대로 다시 일어난다. */
describe('사례비 예산을 넘은 금액', () => {
  it('안 넘으면 0이다', () => {
    const c = compute({ mode: 'net', net: 10_000_000, ratio: 100, rate: 0,
      members: [{ fix: 100_000 }] })
    expect(c.dayOver).toBe(0)
  })

  it('당일 일급이 예산을 넘으면 넘은 만큼이 남는다', () => {
    const big = compute({ mode: 'net', net: 1_000_000, ratio: 10, rate: 100_000,
      members: [{ days: 20 }, { days: 20 }] })
    /* 재원은 0 으로 잘리지만 넘은 금액은 살아 있어야 한다 */
    expect(big.pool).toBe(0)
    expect(big.dayOver).toBeGreaterThan(0)
  })
})

describe('일급 세 단계 — 2026-12-11 규정안', () => {
  /* 규정안에 붙어 있던 두 행사의 표를 그대로 넣고 합계를 맞춰본다.
     「셋업일·행사 당일은 각각 산정」이라 한 사람이 정상 1일 +
     부분 1일 인 경우가 흔하다. 그 경우가 틀리면 여기서 걸린다. */

  /** 일급만 보려고 사례비 재원을 넉넉히 두고 fix 는 비워 둔다. */
  function dayOnly(members: CalcMember[]): number {
    return compute({ mode: 'net', net: 100_000_000, ratio: 100, members })
      .dayTotal
  }

  it('명성교회 VISION & NEWSONG — 155만', () => {
    expect(
      dayOnly([
        { days: 2 }, //            현영  셋업 15 + 당일 15
        { days: 2 }, //            나연  셋업 15 + 당일 15
        { days: 1, d2: 1 }, //     현빈  셋업 10 + 당일 15
        { d2: 2 }, //              준철  셋업 10 + 당일 10
        { days: 1 }, //            어진  당일 15
        { days: 1 }, //            재훈  당일 15
        { d2: 1 }, //              연훈  당일 10
        { d2: 1 }, //              세훈  당일 10
      ]),
    ).toBe(1_550_000)
  })

  it('은구 마약 예방 콘서트 — 80만', () => {
    expect(
      dayOnly([
        { days: 1 }, //  현영
        { days: 1 }, //  나연
        { days: 1 }, //  준철
        { days: 1 }, //  연훈
        { d2: 1 }, //    현빈  부분 참석
        { d2: 1 }, //    수빈  부분 참석
      ]),
    ).toBe(800_000)
  })

  it('단순 방문은 어느 칸에도 안 들어간다 — 0원', () => {
    expect(dayOnly([{ days: 0, d2: 0, d3: 0 }])).toBe(0)
    expect(dayOnly([{}])).toBe(0)
  })

  it('예외적 지원은 5만이다', () => {
    expect(dayOnly([{ d3: 1 }])).toBe(50_000)
    expect(dayOnly([{ days: 1, d2: 1, d3: 1 }])).toBe(300_000)
  })

  it('옛 정산은 전부 정상 참석으로 읽는다', () => {
    /* d2·d3 가 없던 시절 자료다. 숫자가 달라지면 지난 정산이 흔들린다. */
    expect(dayOnly([{ days: 3 }])).toBe(450_000)
    expect(dayOnly([{ w: true }])).toBe(150_000)
  })

  it('단가는 행사마다 고칠 수 있다 — 재훈님 12만 구간이 아직 열려 있다', () => {
    const c = compute({
      mode: 'net',
      net: 100_000_000,
      ratio: 100,
      rate: 150_000,
      rate2: 120_000,
      rate3: 50_000,
      members: [{ days: 1, d2: 1 }],
    })
    expect(c.dayTotal).toBe(270_000)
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

describe('일급 입력 경계값', () => {
  const members = [{ days: 1 }, { d2: 1 }, { d3: 1 }]
  it('빈칸은 등급별 기본값을 쓰고 직접 입력한 0원은 보존한다', () => {
    expect(compute({ members, rate: '', rate2: '', rate3: '' }).dayPay)
      .toEqual([150000, 100000, 50000])
    expect(compute({ members, rate: 0, rate2: '0', rate3: 0 }).dayPay)
      .toEqual([0, 0, 0])
  })
  it('음수 일급이 있는 기존 정산에서도 음수 지급액이 나오지 않는다', () => {
    expect(compute({ members, rate: -1, rate2: '-30000', rate3: -50000 }).dayPay)
      .toEqual([0, 0, 0])
  })
})

describe('원천세 끄기', () => {
  /* 계산서를 끊는 사업자는 3.3% 가 안 붙는다. 체크를 끄면 그 사람은
     신고에서 빠지고, 예산도 그 몫만큼은 103.3% 로 안 잡는다. */
  it('안 적혀 있으면 붙는다', () => {
    expect(memberWh(undefined)).toBe(true)
    expect(memberWh({})).toBe(true)
    expect(memberWh({ nowh: true })).toBe(false)
  })

  it('전원에게 붙으면 지금까지와 똑같다', () => {
    const ev = {
      net: 10_000_000,
      ratio: 50,
      members: [{ fix: 1_000_000 }, { fix: 1_000_000 }],
    }
    const c = compute(ev)
    expect(c.whShare).toBe(1)
    expect(c.payBudget).toBe(c.fundBase - (c.fundBase - Math.round(c.fundBase / 1.033)))
  })

  it('끈 사람은 원천세 합계에서 빠진다', () => {
    const on = compute({
      net: 10_000_000,
      ratio: 50,
      members: [{ fix: 1_000_000 }, { fix: 1_000_000 }],
    })
    const off = compute({
      net: 10_000_000,
      ratio: 50,
      members: [{ fix: 1_000_000 }, { fix: 1_000_000, nowh: true }],
    })
    expect(off.wh).toEqual([true, false])
    expect(off.whTotal).toBe(Math.floor(on.whTotal / 2))
  })

  it('아무에게도 안 붙으면 예산을 그대로 다 나눈다', () => {
    const c = compute({
      net: 10_000_000,
      ratio: 50,
      members: [{ fix: 1_000_000, nowh: true }, { fix: 1_000_000, nowh: true }],
    })
    expect(c.whShare).toBe(0)
    expect(c.whBudget).toBe(0)
    expect(c.payBudget).toBe(c.fundBase)
    expect(c.whTotal).toBe(0)
  })

  it('반반이면 세금 몫도 반만 잡는다', () => {
    const c = compute({
      net: 10_000_000,
      ratio: 50,
      members: [{ fix: 1_000_000 }, { fix: 1_000_000, nowh: true }],
    })
    expect(c.whShare).toBe(0.5)
    expect(c.payBudget).toBeGreaterThan(
      compute({
        net: 10_000_000,
        ratio: 50,
        members: [{ fix: 1_000_000 }, { fix: 1_000_000 }],
      }).payBudget,
    )
  })

  it('금액을 아직 안 적었으면 사람 수로 센다', () => {
    const c = compute({ net: 10_000_000, ratio: 50, members: [{}, { nowh: true }] })
    expect(c.whShare).toBe(0.5)
  })
})
