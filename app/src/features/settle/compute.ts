/* ─── 행사 정산 계산 ───
   erp.html 의 compute() 를 그대로 옮긴 것이다. 숫자가 한 군데라도
   달라지면 안 되는 곳이라 화면에서 떼어내고 테스트를 붙였다.
   고칠 일이 생기면 compute.test.ts 를 먼저 고치고 여기를 고친다. */

export const INC_RATE = 0.03 /* 소득세 */
export const LOC_RATE = 0.003 /* 지방소득세 */
export const WH_RATE = INC_RATE + LOC_RATE /* 원천세 3.3% */

/* ─── 일급은 하루마다 등급이 다르다 (2026-12-11 규정안) ───
   「기본 일급 15만 원 · 전체 참석이 원칙. 10만 원은 부분 참석,
   5만 원은 부분 참석 인정이 어려운 예외적 지원의 정산 기준이다.」
   — MightyBlessing_행사_일급_지급_규정안_수정본_20261211

   셋업일과 행사 당일을 각각 산정하기 때문에, 한 사람이 하루는
   정상, 하루는 부분일 수 있다. 그래서 「며칠 일했나」 하나로는
   못 센다 — 등급마다 일수를 따로 센다.
   단순 방문(0원)은 어느 칸에도 안 넣는다. */
export interface CalcMember {
  /** 정상 참석 일수. 옛 정산은 w 체크 하나가 하루였다. */
  days?: number | string | null
  /** 부분 참석 일수 */
  d2?: number | string | null
  /** 예외적 지원 일수 */
  d3?: number | string | null
  w?: boolean
  /** 대표가 기여도를 보고 직접 적은 금액. 비면 0. */
  fix?: number | string | null
  /** 원천세를 안 붙이는 사람. 계산서를 끊는 사업자가 그렇다.
   *  없는 게 기본이다 — 사례비는 원래 원천세가 붙는다. 끄는 쪽을
   *  적어 두어야 옛 정산이 지금까지와 똑같이 계산된다. */
  nowh?: boolean
}

export interface CalcEvent {
  mode?: 'calc' | string
  rev?: number | string
  opex?: number | string
  tax?: number | string
  net?: number | string
  /** 정상 참석 일급 (기본 15만) */
  rate?: number | string
  /** 부분 참석 일급 (기본 10만) */
  rate2?: number | string
  /** 예외적 지원 일급 (기본 5만) */
  rate3?: number | string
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
  rate2: number
  rate3: number
  ratio: number
  cap: number
  workedCount: number
  dayTotal: number
  fundBase: number
  whBudget: number
  payBudget: number
  whTotal: number
  /** 사람마다 원천세가 붙는지 */
  wh: boolean[]
  /** 세금이 붙는 몫이 전체에서 차지하는 비율. 전원이면 1. */
  whShare: number
  costTotal: number
  pool: number
  /** 당일 일급이 사례비 예산을 넘어선 금액. 안 넘었으면 0.
   *  pool 을 0 으로 자르면 넘었다는 사실이 숫자에서 사라진다 —
   *  재원도 0, 잔액도 0 이라 화면만 보면 딱 맞아떨어진 것처럼 보인다. */
  dayOver: number
  days: number[]
  /** 사람마다 등급별 일수 [정상, 부분, 예외] */
  dayGrades: [number, number, number][]
  /** 사람마다 일급 금액 */
  dayPay: number[]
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

/** 등급별 일수 [정상, 부분, 예외]. 옛 정산은 days 하나뿐이라 전부 정상이다. */
export function memberGrades(
  m: CalcMember | null | undefined,
): [number, number, number] {
  if (!m) return [0, 0, 0]
  const g = (v: unknown) => Math.max(0, num(v, 0))
  const full =
    m.days !== undefined && m.days !== null && m.days !== ''
      ? g(m.days)
      : m.w
        ? 1 /* 옛 정산은 체크 하나 = 하루 */
        : 0
  return [full, g(m.d2), g(m.d3)]
}

/** 일한 날 수 전부. 등급이 섞여 있어도 일수는 일수다. */
export function memberDays(m: CalcMember | null | undefined): number {
  const [a, b, c] = memberGrades(m)
  return a + b + c
}

/** 이 사람의 일급. 등급마다 단가가 다르다. */
export function memberDayPay(
  m: CalcMember | null | undefined,
  rates: [number, number, number],
): number {
  const [a, b, c] = memberGrades(m)
  return a * rates[0] + b * rates[1] + c * rates[2]
}

/** 이 사람에게 원천세가 붙는가. 안 적혀 있으면 붙는다. */
export function memberWh(m: CalcMember | null | undefined): boolean {
  return !m?.nowh
}

/** 대표가 직접 정한 금액. 비어 있으면 null. */
export function memberFix(m: CalcMember | null | undefined): number | null {
  if (!m) return null
  if (m.fix === undefined || m.fix === null || String(m.fix).trim() === '') {
    return null
  }
  return Math.max(0, num(m.fix, 0))
}

export function validDayRate(value: unknown): boolean {
  if (value == null || value === '') return true
  if (typeof value === 'string' && !/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(value)) return false
  const amount = typeof value === 'string' ? Number(value.replaceAll(',', '')) : value
  return typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0
}

export function compute(ev: CalcEvent): Calc {
  const net =
    ev.mode === 'calc'
      ? num(ev.rev) - num(ev.opex) - num(ev.tax)
      : num(ev.net)

  const rate = validDayRate(ev.rate) ? num(ev.rate, 150000) : 0
  const rate2 = validDayRate(ev.rate2) ? num(ev.rate2, 100000) : 0
  const rate3 = validDayRate(ev.rate3) ? num(ev.rate3, 50000) : 0
  const rates: [number, number, number] = [rate, rate2, rate3]
  const ratio = num(ev.ratio, 50) / 100
  const cap = num(ev.cap, 300000)
  const unit = num(ev.unit, 10000) || 1

  const ms = ev.members ?? []
  const dayList = ms.map(memberDays)
  const gradeList = ms.map(memberGrades)
  const dayPay = ms.map((m) => memberDayPay(m, rates))
  /* 사람 수가 아니라 일수의 합 */
  const workedCount = dayList.reduce((a, b) => a + b, 0)
  /* 예전에는 rate × 총일수 하나로 끝났다. 등급이 생긴 뒤로는
     사람마다 따로 세서 더한다 — 같은 하루도 값이 다르다. */
  const dayTotal = dayPay.reduce((a, b) => a + b, 0)
  const fundBase = Math.round(net * ratio)

  /* ─── 예산은 103.3% 로 짠다 ───
     「애초에 행사 예산에 인건비 세금으로 나갈 부분까지 카운트하여
     103.3% 로 예산을 짭니다」 — 김준철, 2026-12-04.
     마블은 원천세 3.3% 를 떼지 않고 전액 보내고 회사가 따로 신고한다.
     그 3.3% 도 이 행사가 쓰는 돈이다. 예산 전부를 사람에게 나눠 주면
     세금 낼 몫이 예산 밖으로 새고, 행사는 3.3% 만큼 조용히 적자가 난다.
     그래서 나눠 줄 수 있는 몫은 예산을 1.033 으로 나눈 것이다.

     다만 모두에게 붙는 건 아니다. 계산서를 끊는 사업자는 원천세가
     없는데, 그 사람 몫까지 3.3% 를 떼 두면 쓸 수 있는 돈이 괜히
     줄어든다. 그래서 세금이 붙는 사람 몫이 전체에서 차지하는 만큼만
     잡는다 — 전원에게 붙으면 지금까지와 똑같은 1.033 이다.
     붙는 비율은 나눠 주려는 금액으로 잰다. 아직 아무 금액도 안 적혀
     있으면 사람 수로 센다 — 금액을 적기 전에도 예산이 보여야 한다. */
  const whList = ms.map(memberWh)
  const wish = ms.map((m, i) => dayPay[i] + (memberFix(m) ?? 0))
  const wishAll = wish.reduce((a, b) => a + b, 0)
  const whShare =
    wishAll > 0
      ? wish.reduce((a, b, i) => a + (whList[i] ? b : 0), 0) / wishAll
      : ms.length
        ? whList.filter(Boolean).length / ms.length
        : 1
  const whBudget = fundBase - Math.round(fundBase / (1 + WH_RATE * whShare))
  const payBudget = fundBase - whBudget

  /* 당일 일급도 사례비 예산에서 나간다. 예전에는 「운영비 별도」로
     빼 둘 수 있었는데, 그러면 일급이 예산 밖으로 새면서 지급 후
     잔액이 남는 것처럼 보였다. 실제로는 적자인데 화면은 흑자였다. */
  let pool = payBudget - dayTotal
  /* ── 넘은 만큼을 따로 들고 간다 (2026-12-15) ──
     0 으로 자르기만 하면 「실제로는 적자인데 화면은 흑자」가 바로 위
     주석의 경고 그대로 다시 일어난다. 자르되, 얼마나 넘었는지는 남긴다. */
  const dayOver = pool < 0 ? -pool : 0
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
    /* 사업자는 빼고 센다. 안 빼면 신고할 일 없는 세금이 장부에 남는다. */
    if (!whList[i]) return
    const a = dayPay[i] + num(alloc[i], 0)
    if (a <= 0) return
    whTotal += Math.floor(a * INC_RATE) + Math.floor(a * LOC_RATE)
  })

  return {
    net,
    rate,
    rate2,
    rate3,
    ratio,
    cap,
    workedCount,
    dayTotal,
    fundBase,
    whBudget,
    payBudget,
    whTotal,
    wh: whList,
    whShare,
    costTotal: payTotal0 + whTotal,
    pool,
    dayOver,
    days: dayList,
    dayGrades: gradeList,
    dayPay,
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
