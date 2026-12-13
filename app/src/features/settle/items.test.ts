/* 자료는 전부 지어낸 것이다. 저장소가 공개라 실제 장부를 넣지 않는다. */

import { describe, it, expect } from 'vitest'
import { evItemsOf, fullItem, guessCode, itemCodes, rowOfEvent } from './items'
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
