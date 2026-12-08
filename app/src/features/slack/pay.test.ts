import { describe, it, expect } from 'vitest'
import { dueSay, paidSay } from './pay'
import { sayText, type SlackConf } from './conf'
import type { Doc } from '../docs/doc'

const sl: SlackConf = { hook: 'https://hooks.slack.com/x', base: 'https://erp.example/' }
const here = 'https://erp.example/'
const d = {
  id: 'd1',
  type: 'expense',
  title: '11월 사무용품',
  payee: '○○문구',
  items: [{ qty: 2, price: 90000 }],
} as Doc

describe('지급 알림', () => {
  it('예정은 날짜를 한글로 풀어 적는다', () => {
    const t = sayText('due', dueSay(d, '2026-12-20', sl, here), here)
    expect(t).toContain(':calendar: 지급 예정 — 11월 사무용품')
    expect(t).toContain('12월 20일에 나갈 예정입니다')
    expect(t).toContain('180,000원')
    expect(t).toContain('○○문구')
    expect(t).toContain('<https://erp.example/docs/d/d1|문서 보기>')
  })

  it('지급 완료는 통장과 처리한 사람을 적는다', () => {
    const t = sayText(
      'paid',
      paidSay(d, { on: '2026-12-09', by: '김회계', bank: '국민 주계좌', keepSched: '' }, sl, here),
      here,
    )
    expect(t).toContain(':moneybag: 지급 완료 — 11월 사무용품')
    expect(t).toContain('12월 9일 이체 완료 · 처리 김회계')
    expect(t).toContain('국민 주계좌')
    expect(t).not.toContain('예정 대비')
  })

  it('예정과 실제가 다르면 그 차이를 적는다', () => {
    const t = sayText(
      'paid',
      paidSay(
        d,
        { on: '2026-12-09', by: '김회계', bank: '', keepSched: '2026-12-01' },
        sl,
        here,
      ),
      here,
    )
    expect(t).toContain('예정 2026-12-01 → 실제 2026-12-09')
    /* 통장을 안 골랐으면 「—」 로 적는다 — 빈 줄로 두면 안 보낸 것이 된다 */
    expect(t).toContain('*통장*\n—')
  })

  it('같은 날 나갔으면 차이를 적지 않는다', () => {
    const t = sayText(
      'paid',
      paidSay(
        d,
        { on: '2026-12-01', by: '김회계', bank: '국민', keepSched: '2026-12-01' },
        sl,
        here,
      ),
      here,
    )
    expect(t).not.toContain('예정 대비')
  })
})
