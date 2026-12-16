/* 자료는 전부 지어낸 것이다. 저장소가 공개라 실제 장부를 넣지 않는다. */

import { describe, it, expect } from 'vitest'
import {
  codeParts,
  evItemsOf,
  fullItem,
  guessCode,
  itemCodes,
  looseCodes,
  rowOfEvent,
} from './items'
import type { LedRowFull } from '../acct/ledger'

const L = (o: Partial<LedRowFull>): LedRowFull =>
  ({ id: 'l1', on: '2026-05-23', dir: 'out', amt: 1000, bank: 'b1', ...o }) as LedRowFull

describe('fullItem', () => {
  it('코드와 항목을 밑줄로 잇는다', () => {
    expect(fullItem('260523_가나', '매출')).toBe('260523_가나_매출')
  })
  it('코드가 없으면 항목만. 밑줄만 붙으면 빈 행사가 생긴다', () => {
    expect(fullItem('', '매출')).toBe('매출')
    expect(fullItem('260523_가나', '')).toBe('')
  })
})

describe('rowOfEvent', () => {
  it('ev 가 같으면 이 행사 줄이다', () => {
    expect(rowOfEvent(L({ ev: 'e1' }), 'e1', '')).toBe(true)
  })
  it('세부항목의 코드가 같아도 이 행사 줄이다', () => {
    expect(rowOfEvent(L({ item: '260523_가나_매출' }), 'e9', '260523_가나')).toBe(true)
  })
  it('코드가 다르면 아니다', () => {
    expect(rowOfEvent(L({ item: '260101_다라_매출' }), 'e9', '260523_가나')).toBe(false)
  })
  it('코드를 안 정했으면 ev 로만 본다', () => {
    expect(rowOfEvent(L({ item: '260523_가나_매출' }), 'e9', '')).toBe(false)
  })
})

describe('evItemsOf', () => {
  const ev = { id: 'e1', code: '260523_가나' }
  const ledger: LedRowFull[] = [
    L({ id: 'a', dir: 'in', amt: 5000, item: '260523_가나_매출' }),
    L({ id: 'b', dir: 'out', amt: 2000, item: '260523_가나_공연비' }),
    L({ id: 'c', dir: 'out', amt: 1000, item: '260523_가나_공연비' }),
    L({ id: 'd', dir: 'out', amt: 300, ev: 'e1', item: '사례비' }),
    L({ id: 'z', dir: 'in', amt: 9999, item: '260101_다라_매출' }),
  ]

  it('코드로도 ev 로도 모은다', () => {
    const r = evItemsOf(ev, ledger)
    expect(r.rows.map((x) => x.id).sort()).toEqual(['a', 'b', 'c', 'd'])
  })

  it('항목별로 묶고 코드를 뗀 이름을 쓴다', () => {
    const g = evItemsOf(ev, ledger).groups
    expect(g.map((x) => x.item)).toEqual(['매출', '공연비', '사례비'])
    expect(g[1].out).toBe(3000)
    expect(g[1].rows.length).toBe(2)
  })

  it('수입과 지출을 따로 세고 합을 낸다', () => {
    const r = evItemsOf(ev, ledger)
    expect(r.inn).toBe(5000)
    expect(r.out).toBe(3300)
    expect(r.net).toBe(1700)
  })

  it('통장 이동은 행사 돈이 아니다', () => {
    const r = evItemsOf(ev, [L({ id: 'm', dir: 'move', amt: 7000, ev: 'e1' })])
    expect(r.rows).toEqual([])
    expect(r.net).toBe(0)
  })

  it('항목이 비면 「항목 없음」으로 모은다 — 숨기면 합이 안 맞는다', () => {
    const r = evItemsOf(ev, [L({ id: 'x', ev: 'e1', item: '' })])
    expect(r.groups[0].item).toBe('항목 없음')
  })
})

describe('itemCodes · guessCode', () => {
  const ledger = [
    L({ item: '260523_가나_매출' }),
    L({ item: '260523_가나_공연비' }),
    L({ item: '260101_다라_매출' }),
    L({ item: '기타회비' }),
  ]

  it('장부에 쓰인 코드를 모은다 — 최근 것이 위로', () => {
    expect(itemCodes(ledger)).toEqual(['260523_가나', '260101_다라'])
  })

  it('행사 이름이 든 코드 하나면 추천한다', () => {
    expect(guessCode('가나', itemCodes(ledger))).toBe('260523_가나')
  })

  it('안 걸리면 비워 둔다', () => {
    expect(guessCode('마바', itemCodes(ledger))).toBe('')
  })

  it('둘 이상 걸리면 사람이 고른다 — 1·2차가 따로 있는 행사가 그렇다', () => {
    const two = itemCodes([L({ item: '260523_가나_매출' }), L({ item: '260601_가나_매출' })])
    expect(two.length).toBe(2)
    expect(guessCode('가나', two)).toBe('')
  })

  it('한 글자 이름으로는 추천하지 않는다 — 아무 데나 걸린다', () => {
    expect(guessCode('가', itemCodes(ledger))).toBe('')
  })
})

describe('codeParts — 코드에서 이름과 날짜를 뽑는다', () => {
  it('앞 여섯 자리가 날짜다', () => {
    expect(codeParts('260523_WELOVE화해')).toEqual({
      on: '2026-05-23',
      name: 'WELOVE화해',
    })
  })

  it('날짜가 아니면 지어내지 않는다', () => {
    expect(codeParts('WELOVE_화해')).toEqual({ on: '', name: '화해' })
  })

  it('달이나 날이 말이 안 되면 날짜로 안 읽는다', () => {
    expect(codeParts('269932_가나').on).toBe('')
  })

  it('밑줄이 없으면 코드를 통째로 이름으로 쓴다', () => {
    expect(codeParts('THESENT')).toEqual({ on: '', name: 'THESENT' })
  })
})

describe('looseCodes — 장부에만 있는 행사', () => {
  const ledger = [
    L({ item: '260523_화해_매출', dir: 'in', amt: 5_000_000 }),
    L({ item: '260523_화해_운영비', dir: 'out', amt: 2_000_000 }),
    L({ item: '260424_센트_공연비', dir: 'out', amt: 700_000 }),
    L({ item: '월세', dir: 'out', amt: 400_000 }),
    L({ item: '260101_이동_매출', dir: 'move', amt: 1_000_000 }),
  ]

  it('행사가 안 쓰고 있는 코드만 모은다', () => {
    const got = looseCodes(ledger, [{ code: '260424_센트' }])
    expect(got.map((c) => c.code)).toEqual(['260523_화해'])
  })

  it('코드마다 건수와 수지를 센다', () => {
    const got = looseCodes(ledger, [])
    const a = got.find((c) => c.code === '260523_화해')!
    expect(a).toMatchObject({ n: 2, inn: 5_000_000, out: 2_000_000, net: 3_000_000 })
  })

  it('코드 없는 항목과 통장 이동은 안 센다', () => {
    const got = looseCodes(ledger, [])
    expect(got.map((c) => c.code)).toEqual(['260523_화해', '260424_센트'])
  })

  it('전부 이어져 있으면 빈 목록이다', () => {
    const got = looseCodes(ledger, [{ code: '260523_화해' }, { code: '260424_센트' }])
    expect(got).toEqual([])
  })

  it('최근 코드가 앞에 온다', () => {
    const got = looseCodes(ledger, [])
    expect(got[0].code).toBe('260523_화해')
  })
})
