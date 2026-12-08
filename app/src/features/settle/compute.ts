/* ─── 행사 정산 계산 ───
   erp.html 의 compute() 를 그대로 옮긴 것이다. 숫자가 한 군데라도
   달라지면 안 되는 곳이라 화면에서 떼어내고 테스트를 붙였다.
   고칠 일이 생기면 compute.test.ts 를 먼저 고치고 여기를 고친다. */

export const INC_RATE = 0.03 /* 소득세 */
export const LOC_RATE = 0.003 /* 지방소득세 */
export const WH_RATE = INC_RATE + LOC_RATE /* 원천세 3.3% */

export interface CalcMember {
  /** 일한 날 수. 옛 정산은 w 체크 하나가 하루였다. */
  days?: number | string | null
  w?: boolean
  /** 대표가 기여도를 보고 직접 적은 금액. 비면 0. */
  fix?: number | string | null
}

export interface CalcEvent {
  mode?: 'calc' | string
  rev?: number | string
  opex?: number | string
  tax?: number | string
  net?: number | string
  /** 하루 일급 */
  rate?: number | string
  /** 순익 중 사례비로 돌리는 비율(%) */
  ratio?: number | string
  /** 1인 상한 */
  cap?: number | string
  /** 배분 단위 */
  unit?: number | string
  members?: CalcMember[]
}

export interface Calc {
  net: number
  rate: number
  ratio: number
  cap: number
  workedCount: number
  dayTotal: number
  fundBase: number
  whBudget: number
  payBudget: number
  whTotal: number
  costTotal: number
  pool: number
  days: number[]
  fixed: (number | null)[]
  alloc: number[]
  capped: boolean[]
  anyCap: boolean
  want: number[]
  wantTotal: number
  scale: number
  scaled: boolean
  over: boolean
  prepTotal: number
  leftover: number
  payTotal: number
}

export function num(v: unknown, dflt = 0): number {
  if (v === undefined || v === null || v === '') return dflt
  const n = Number(String(v).replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : dflt
}

export function memberDays(m: CalcMember | null | undefined): number {
  if (!m) return 0
  if (m.days !== undefined && m.days !== null && m.days !== '') {
    return Math.max(0, num(m.days, 0))
  }
  return m.w ? 1 : 0 /* 옛 정산은 체크 하나 = 하루 */
}

/** 대표가 직접 정한 금액. 비어 있으면 null. */
export function memberFix(m: CalcMember | null | undefined): number | null {
  if (!m) return null
  if (m.fix === undefined || m.fix === null || String(m.fix).trim() === '') {
    return null
  }
  return Math.max(0, num(m.fix, 0))
}

export function compute(ev: CalcEvent): Calc {
  const net =
    ev.mode === 'calc'
      ? num(ev.rev) - num(ev.opex) - num(ev.tax)
      : num(ev.net)

  const rate = num(ev.rate, 150000)
  const ratio = num(ev.ratio, 50) / 100
  const cap = num(ev.cap, 300000)
  const unit = num(ev.unit, 10000) || 1

  const ms = ev.members ?? []
  const dayList = ms.map(memberDays)
  /* 사람 수가 아니라 일수의 합 */
  const workedCount = dayList.reduce((a, b) => a + b, 0)
  const dayTotal = rate * workedCount
  const fundBase = Math.round(net * ratio)

  /* ─── 예산은 103.3% 로 짠다 ───
     「애초에 행사 예산에 인건비 세금으로 나갈 부분까지 카운트하여
     103.3% 로 예산을 짭니다」 — 김준철, 2026-12-04.
     마블은 원천세 3.3% 를 떼지 않고 전액 보내고 회사가 따로 신고한다.
     그 3.3% 도 이 행사가 쓰는 돈이다. 예산 전부를 사람에게 나눠 주면
     세금 낼 몫이 예산 밖으로 새고, 행사는 3.3% 만큼 조용히 적자가 난다.
     그래서 나눠 줄 수 있는 몫은 예산을 1.033 으로 나눈 것이다. */
  const whBudget = fundBase - Math.round(fundBase / (1 + WH_RATE))
  const payBudget = fundBase - whBudget

  /* 당일 일급도 사례비 예산에서 나간다. 예전에는 「운영비 별도」로
     빼 둘 수 있었는데, 그러면 일급이 예산 밖으로 새면서 지급 후
     잔액이 남는 것처럼 보였다. 실제로는 적자인데 화면은 흑자였다. */
  let pool = payBudget - dayTotal
  if (pool < 0) pool = 0

  /* 금액은 대표가 적는다. 점수로 나누던 것은 걷어냈다. */
  let alloc = ms.map((m) => {
    const v = memberFix(m)
    return v === null ? 0 : v
  })

  /* ─── 예산을 넘으면 다 같이 줄인다 ───
     누구 하나를 골라 깎지 않고 전부를 같은 비율로 줄인다.
     기여의 순서와 간격이 그대로 남는 게 손으로 고르는 것보다 설명이 된다.
     「배분 단위」로 내림한다. 내림한 나머지는 쓰지 않고 남긴다. */
  const want = alloc.slice()
  const wantTotal = want.reduce((a, b) => a + b, 0)
  let scale = 1
  if (wantTotal > pool && wantTotal > 0) {
    scale = pool / wantTotal
    alloc = want.map((v) => Math.floor((v * scale) / unit) * unit)
  }
  const scaled = scale < 1

  const capped = alloc.map((v) => v > cap)
  const prepTotal = alloc.reduce((a, b) => a + b, 0)

  /* 실제로 나간 사례비에 붙는 원천세. 예산 몫(whBudget)이 아니라
     지급액 기준이다 — 신고도 장부도 이 숫자로 간다.
     총액에 한 번 걸지 않고 사람마다 건다. 지급명세서가 사람마다
     내림해서 계산하므로, 총액에 걸면 1원 단위에서 신고 서류와
     어긋난다 — 회계가 두 숫자를 맞춰 보는 자리가 생긴다. */
  const payTotal0 = dayTotal + prepTotal
  let whTotal = 0
  ms.forEach((_m, i) => {
    const a = dayList[i] * rate + num(alloc[i], 0)
    if (a <= 0) return
    whTotal += Math.floor(a * INC_RATE) + Math.floor(a * LOC_RATE)
  })

  return {
    net,
    rate,
    ratio,
    cap,
    workedCount,
    dayTotal,
    fundBase,
    whBudget,
    payBudget,
    whTotal,
    costTotal: payTotal0 + whTotal,
    pool,
    days: dayList,
    fixed: ms.map(memberFix),
    alloc,
    capped,
    anyCap: capped.some(Boolean),
    want,
    wantTotal,
    scale,
    scaled,
    over: prepTotal > pool,
    prepTotal,
    leftover: pool - prepTotal,
    payTotal: dayTotal + prepTotal,
  }
}
