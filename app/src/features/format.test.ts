import { describe, expect, it } from 'vitest'
import { ymd, ymdhm } from './format'

/* 결재 기록에 몇 시 몇 분이 찍히느냐를 보는 자리다.
   같은 날 안에서 앞뒤를 가려야 하는 일이라 분까지 맞아야 한다. */
describe('ymdhm', () => {
  it('시각이 붙은 값은 날짜와 시각을 같이 준다', () => {
    const at = new Date(2026, 11, 14, 21, 5).toISOString()
    expect(ymdhm(at)).toBe('2026-12-14 21:05')
  })

  it('한 자리 수는 0 을 채운다', () => {
    const at = new Date(2026, 0, 3, 9, 7).toISOString()
    expect(ymdhm(at)).toBe('2026-01-03 09:07')
  })

  it('자정 직후도 그 날로 센다', () => {
    const at = new Date(2026, 11, 14, 0, 2).toISOString()
    expect(ymdhm(at)).toBe('2026-12-14 00:02')
  })

  /* 없는 시각을 0시로 지어내면 「새벽에 결재했다」는 거짓말이 된다. */
  it('날짜만 담긴 값에는 시각을 지어내지 않는다', () => {
    expect(ymdhm('2026-12-14')).toBe('2026-12-14')
  })

  it('빈 값과 못 읽는 값은 조용히 넘긴다', () => {
    expect(ymdhm('')).toBe('')
    expect(ymdhm(null)).toBe('')
    expect(ymdhm(undefined)).toBe('')
    expect(ymdhm('뭐라고요')).toBe('뭐라고요')
  })

  it('같은 날 찍힌 둘을 글자만 견줘도 앞뒤가 나온다', () => {
    const a = ymdhm(new Date(2026, 11, 14, 9, 30).toISOString())
    const b = ymdhm(new Date(2026, 11, 14, 14, 5).toISOString())
    expect(a < b).toBe(true)
  })

  it('날짜 부분은 ymd 와 어긋나지 않는다', () => {
    const at = new Date(2026, 11, 14, 23, 50).toISOString()
    expect(ymdhm(at).slice(0, 10)).toBe(ymd(at))
  })
})
