import { describe, expect, it } from 'vitest'
import { paidSay, settleRows, settleSay } from './settle'
import type { MbEvent } from '../../types/db'

const HERE = 'https://erp.example.com/'
const SL = { hook: 'https://hooks.slack.com/x' }

function ev(over: Partial<MbEvent> = {}): MbEvent {
  return {
    id: 'ev1',
    name: '에버랜드 크리스마스',
    on: '2026-11-28',
    status: 'submitted',
    mode: 'calc',
    rev: 6_000_000,
    opex: 500_000,
    rate: 150_000,
    ratio: 50,
    cap: 300_000,
    unit: 10_000,
    members: [
      { n: '이팀원', days: 1, fix: 200_000 },
      { n: '박팀원', days: 1, fix: 200_000 },
    ],
    ...over,
  }
}

describe('정산 알림에 들어가는 줄', () => {
  it('행사·일자·인원·지급 총액', () => {
    const r = settleRows(ev())
    expect(r.map((x) => x[0])).toEqual(['행사', '일자', '인원', '지급 총액'])
    expect(r[1][1]).toBe('11월 28일')
    expect(r[2][1]).toBe('2명')
  })

  it('이름이 없으면 줄표', () => {
    expect(settleRows(ev({ name: '' }))[0][1]).toBe('—')
  })
})

describe('한 사람에게 보낼 한 통', () => {
  it('그 정산 주소로 바로 간다', () => {
    const s = settleSay(ev(), '올렸습니다', '결재하러 가기', 'a@mb.com', SL, HERE)
    expect(s.link).toBe('https://erp.example.com/settle/ev1')
    expect(s.to).toBe('a@mb.com')
    expect(s.what).toBe('에버랜드 크리스마스 정산')
  })

  it('메일 주소가 없으면 빈 채로 둔다 — 채널로 간다', () => {
    /* 조용히 사라지는 것보다 낫다. */
    expect(settleSay(ev(), 'x', 'y', '', SL, HERE).to).toBe('')
  })

  it('무엇을 하라는 말이 비면 기본 문구', () => {
    expect(settleSay(ev(), 'x', '', '', SL, HERE).cta).toBe('정산표 보기')
  })
})

describe('지급 완료', () => {
  const nums = {
    gross: 1_050_000,
    tax: 34_650,
    net: 1_050_000,
    withheld: false,
    bankName: '주거래통장',
  }

  it('돈 채널로 가는 종류다', () => {
    expect(paidSay(ev(), '2026-12-08', nums, SL, HERE).kind).toBe('settled')
  })

  it('떼지 않았으면 회사가 부담해 익월 신고한다고 적는다', () => {
    /* 「원천세 0원」이라고 적으면 받는 사람이 세금이 없는 줄 안다.
       마블은 떼지 않고 기관이 부담해 다음 달에 신고한다. */
    const rows = paidSay(ev(), '2026-12-08', nums, SL, HERE).say.rows!
    expect(rows).toContainEqual(['원천세 (회사 부담)', '34,650원 · 익월 신고'])
    expect(rows).toContainEqual(['실제 이체', '1,050,000원'])
  })

  it('떼고 보냈으면 공제로 적고 뺀 표시를 붙인다', () => {
    const rows = paidSay(
      ev(),
      '2026-12-08',
      { ...nums, withheld: true, net: 1_015_350 },
      SL,
      HERE,
    ).say.rows!
    expect(rows).toContainEqual(['원천세 공제', '−34,650원'])
    expect(rows).toContainEqual(['실제 이체', '1,015,350원'])
  })

  it('통장을 안 골랐으면 줄표', () => {
    const rows = paidSay(ev(), '2026-12-08', { ...nums, bankName: '' }, SL, HERE).say.rows!
    expect(rows).toContainEqual(['통장', '—'])
  })

  it('이체한 날을 월·일로 적는다', () => {
    expect(paidSay(ev(), '2026-12-08', nums, SL, HERE).say.sub).toBe(
      '12월 8일 이체 완료 · 2명',
    )
  })
})
