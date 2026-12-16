/* erp.html 의 compute() 를 손대지 않고 그대로 베껴 온 것이다.
   새로 옮긴 compute.ts 와 같은 답이 나오는지 대조하는 용도로만 쓴다.
   옛 앱을 고치면 여기도 같이 고친다 — 둘이 갈라지면 대조가 아무것도
   확인하지 않는다.
   화면에서는 절대 부르지 않는다. 전환이 끝나고 한참 지나서,
   숫자가 맞다는 확신이 서면 이 파일과 테스트를 같이 지운다. */

var INC_RATE = 0.03,
  LOC_RATE = 0.003,
  WH_RATE = INC_RATE + LOC_RATE

function num(v, dflt) {
  if (dflt === undefined) dflt = 0
  if (v === undefined || v === null || v === '') return dflt
  var n = Number(String(v).replace(/[^0-9.-]/g, ''))
  return isFinite(n) ? n : dflt
}
function memberGrades(m) {
  if (!m) return [0, 0, 0]
  function g(v) {
    return Math.max(0, num(v, 0))
  }
  var full =
    m.days !== undefined && m.days !== null && m.days !== ''
      ? g(m.days)
      : m.w
        ? 1
        : 0
  return [full, g(m.d2), g(m.d3)]
}
function memberDays(m) {
  var g = memberGrades(m)
  return g[0] + g[1] + g[2]
}
function memberDayPay(m, rates) {
  var g = memberGrades(m)
  return g[0] * rates[0] + g[1] * rates[1] + g[2] * rates[2]
}
function memberWh(m) {
  return !(m && m.nowh)
}
function memberFix(m) {
  if (!m) return null
  if (m.fix === undefined || m.fix === null || String(m.fix).trim() === '')
    return null
  return Math.max(0, num(m.fix, 0))
}

export function legacyCompute(ev) {
  var net =
    ev.mode === 'calc' ? num(ev.rev) - num(ev.opex) - num(ev.tax) : num(ev.net)
  var rate = num(ev.rate, 150000),
    rate2 = num(ev.rate2, 100000),
    rate3 = num(ev.rate3, 50000),
    rates = [rate, rate2, rate3],
    ratio = num(ev.ratio, 50) / 100,
    cap = num(ev.cap, 300000),
    unit = num(ev.unit, 10000) || 1
  var ms = ev.members || []
  var dayList = ms.map(memberDays)
  var gradeList = ms.map(memberGrades)
  var dayPay = ms.map(function (m) {
    return memberDayPay(m, rates)
  })
  var workedCount = dayList.reduce(function (a, b) {
    return a + b
  }, 0)
  var dayTotal = dayPay.reduce(function (a, b) {
      return a + b
    }, 0),
    fundBase = Math.round(net * ratio)
  var whList = ms.map(memberWh)
  var wish = ms.map(function (m, i) {
    var v = memberFix(m)
    return dayPay[i] + (v === null ? 0 : v)
  })
  var wishAll = wish.reduce(function (a, b) {
    return a + b
  }, 0)
  var whShare =
    wishAll > 0
      ? wish.reduce(function (a, b, i) {
          return a + (whList[i] ? b : 0)
        }, 0) / wishAll
      : ms.length
        ? whList.filter(Boolean).length / ms.length
        : 1
  var whBudget = fundBase - Math.round(fundBase / (1 + WH_RATE * whShare))
  var payBudget = fundBase - whBudget
  var pool = payBudget - dayTotal
  if (pool < 0) pool = 0
  var alloc = ms.map(function (m) {
    var v = memberFix(m)
    return v === null ? 0 : v
  })
  var want = alloc.slice()
  var wantTotal = want.reduce(function (a, b) {
    return a + b
  }, 0)
  var scale = 1
  if (wantTotal > pool && wantTotal > 0) {
    scale = pool / wantTotal
    alloc = want.map(function (v) {
      return Math.floor((v * scale) / unit) * unit
    })
  }
  var scaled = scale < 1
  var capped = alloc.map(function (v) {
    return v > cap
  })
  var prepTotal = alloc.reduce(function (a, b) {
    return a + b
  }, 0)
  var payTotal0 = dayTotal + prepTotal,
    whTotal = 0
  ms.forEach(function (m, i) {
    if (!whList[i]) return
    var a = dayPay[i] + num(alloc[i], 0)
    if (a <= 0) return
    whTotal += Math.floor(a * INC_RATE) + Math.floor(a * LOC_RATE)
  })
  return {
    net: net,
    rate: rate,
    rate2: rate2,
    rate3: rate3,
    ratio: ratio,
    cap: cap,
    workedCount: workedCount,
    dayTotal: dayTotal,
    fundBase: fundBase,
    whBudget: whBudget,
    payBudget: payBudget,
    whTotal: whTotal,
    wh: whList,
    whShare: whShare,
    costTotal: payTotal0 + whTotal,
    pool: pool,
    days: dayList,
    dayGrades: gradeList,
    dayPay: dayPay,
    fixed: ms.map(memberFix),
    alloc: alloc,
    capped: capped,
    anyCap: capped.some(Boolean),
    want: want,
    wantTotal: wantTotal,
    scale: scale,
    scaled: scaled,
    over: prepTotal > pool,
    prepTotal: prepTotal,
    leftover: pool - prepTotal,
    payTotal: dayTotal + prepTotal,
  }
}
