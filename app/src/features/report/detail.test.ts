/* 자료는 전부 지어낸 것이다. 저장소가 공개라 실제 장부를 넣지 않는다.

   여기서 가장 중요한 것은 「총괄과 같은 숫자가 나오는가」다. 달을
   귀속 월로 묶고 통장 이동을 빼는 두 가지가 총괄과 어긋나면, 총괄에서
   눌러 들어온 사람이 다른 합계를 보게 된다. */

import { describe, it, expect } from 'vitest'
import {
  detailOf,
  detailRows,
  itemBriefs,
  bizNames,
  matchItem,
  itemNames,
  monthsOf,
  sumRows,
  NO_BIZ,
  NO_ITEM,
} from './detail'
import { totalOf } from './total'
import type { LedRowFull } from '../acct/ledger'

const BIZ = ['가. 운영비', '나. 컨테이너', '다. 예배운영', '라. 사업비']

let n = 0
function row(p: Partial<LedRowFull>): LedRowFull {
  return {
    id: 'r' + ++n,
    on: '2026-01-01',
    dir: 'out',
    amt: 0,
    bank: 'b1',
    ...p,
  } as LedRowFull
}

describe('세부항목 맞추기', () => {
  it('글자가 같으면 든다', () => {
    expect(matchItem('월세', '월세')).toBe(true)
  })

  it('행사 코드를 주면 그 밑의 항목이 다 든다', () => {
    expect(matchItem('260523_가나_매출', '260523_가나')).toBe(true)
    expect(matchItem('260523_가나_공연비', '260523_가나')).toBe(true)
  })

  it('다른 행사의 항목은 안 든다', () => {
    expect(matchItem('260601_다라_매출', '260523_가나')).toBe(false)
  })

  it('세부항목이 비면 「(세부항목 없음)」으로 본다', () => {
    expect(matchItem('', NO_ITEM)).toBe(true)
    expect(matchItem(undefined, NO_ITEM)).toBe(true)
  })
})

describe('사업 이름', () => {
  it('목록 차례가 먼저고, 목록에 없는 사업은 뒤에 붙는다', () => {
    const rows = [row({ biz: '마. 새사업' }), row({ biz: '가. 운영비' })]
    expect(bizNames(rows, BIZ)).toEqual([...BIZ, '마. 새사업'])
  })

  it('사업이 빈 줄은 「(사업 없음)」으로 선다', () => {
    expect(bizNames([row({ biz: '' })], BIZ)).toEqual([...BIZ, NO_BIZ])
  })

  it('통장 이동은 사업을 만들지 않는다', () => {
    expect(bizNames([row({ dir: 'move', biz: '마. 새사업' })], BIZ)).toEqual(BIZ)
  })
})

describe('거르기', () => {
  const rows = [
    row({ on: '2026-03-02', biz: '가. 운영비', item: '월세', amt: 500000 }),
    row({ on: '2026-03-20', biz: '가. 운영비', item: '구독료', amt: 30000 }),
    row({ on: '2026-04-01', biz: '가. 운영비', item: '월세', amt: 500000, ym: 3 }),
    row({ on: '2026-03-05', biz: '라. 사업비', item: '재료비', amt: 70000 }),
    row({ on: '2026-03-07', dir: 'move', bank: 'b1', to: 'b2', amt: 1000000 }),
  ]

  it('통장 이동은 늘 뺀다', () => {
    expect(detailRows(rows, {}).some((r) => r.dir === 'move')).toBe(false)
  })

  it('사업으로 거른다', () => {
    expect(detailRows(rows, { biz: '라. 사업비' }).map((r) => r.item)).toEqual([
      '재료비',
    ])
  })

  it('달은 날짜가 아니라 귀속 월로 묶는다', () => {
    /* 4/1 에 나갔지만 3 월 몫인 줄이 3 월에 들어야 총괄과 같아진다. */
    const m3 = detailRows(rows, { biz: '가. 운영비', month: 3 })
    expect(m3.length).toBe(3)
    expect(detailRows(rows, { biz: '가. 운영비', month: 4 }).length).toBe(0)
  })

  it('세부항목으로 거른다', () => {
    expect(detailRows(rows, { item: '월세' }).length).toBe(2)
  })

  it('거래처와 사용내역에서 찾는다', () => {
    const r = [
      row({ party: '한빛부동산', memo: '3월 월세' }),
      row({ party: '구름서비스', memo: '구독료' }),
    ]
    expect(detailRows(r, { q: '한빛' }).length).toBe(1)
    expect(detailRows(r, { q: '구독' }).length).toBe(1)
    expect(detailRows(r, { q: '없는말' }).length).toBe(0)
  })

  it('날짜 오름차순이다 — 시트와 같은 차례', () => {
    expect(detailRows(rows, { biz: '가. 운영비' }).map((r) => r.on)).toEqual([
      '2026-03-02',
      '2026-03-20',
      '2026-04-01',
    ])
  })
})

describe('세부항목 색인', () => {
  const rows = [
    row({ item: '월세', dir: 'out', amt: 500000 }),
    row({ item: '월세', dir: 'out', amt: 500000 }),
    row({ item: '구독료', dir: 'out', amt: 30000 }),
    row({ item: '', dir: 'in', amt: 10000 }),
  ]

  it('항목마다 건수와 입금·출금을 센다', () => {
    const b = itemBriefs(rows)
    const 월세 = b.find((x) => x.item === '월세')!
    expect(월세.n).toBe(2)
    expect(월세.outSum).toBe(1000000)
    expect(월세.net).toBe(-1000000)
  })

  it('이름순이고 「(세부항목 없음)」은 맨 밑이다', () => {
    expect(itemBriefs(rows).map((x) => x.item)).toEqual([
      '구독료',
      '월세',
      NO_ITEM,
    ])
  })
})

describe('색인은 세부항목을 골라도 줄지 않는다', () => {
  const rows = [
    row({ biz: '가. 운영비', item: '월세', amt: 500000 }),
    row({ biz: '가. 운영비', item: '구독료', amt: 30000 }),
  ]

  it('고른 항목만 표에 남고, 색인에는 둘 다 있다', () => {
    const d = detailOf(rows, { biz: '가. 운영비', item: '월세' })
    expect(d.rows.length).toBe(1)
    expect(d.items.map((x) => x.item)).toEqual(['구독료', '월세'])
  })
})

describe('총괄과 같은 숫자가 나온다', () => {
  const rows = [
    row({ on: '2026-03-02', biz: '가. 운영비', dir: 'out', amt: 500000 }),
    row({ on: '2026-04-01', biz: '가. 운영비', dir: 'out', amt: 300000, ym: 3 }),
    row({ on: '2026-03-09', biz: '가. 운영비', dir: 'in', amt: 120000 }),
    row({ on: '2026-03-11', biz: '다. 예배운영', dir: 'in', amt: 1000000 }),
    row({ on: '2026-03-12', dir: 'move', bank: 'b1', to: 'b2', amt: 2000000 }),
  ]
  const t = totalOf(rows, BIZ)

  it('사업 한 해 합계가 총괄과 같다', () => {
    const d = detailOf(rows, { biz: '가. 운영비' })
    const b = t.biz.find((x) => x.biz === '가. 운영비')!
    expect(d.inSum).toBe(b.inAll)
    expect(d.outSum).toBe(b.outAll)
    expect(d.net).toBe(b.netAll)
  })

  it('달 하나도 총괄의 그 칸과 같다', () => {
    const d = detailOf(rows, { biz: '가. 운영비', month: 3 })
    const b = t.biz.find((x) => x.biz === '가. 운영비')!
    expect(d.outSum).toBe(b.outSum[2])
    expect(d.inSum).toBe(b.inSum[2])
  })

  it('통장 이동은 양쪽 다 안 센다', () => {
    expect(sumRows(rows).inSum).toBe(1120000)
    expect(sumRows(rows).outSum).toBe(800000)
  })
})

describe('장부에 있는 달', () => {
  it('귀속 월 기준이고 오름차순이다', () => {
    const rows = [
      row({ on: '2026-04-01', ym: 3 }),
      row({ on: '2026-01-05' }),
      row({ on: '2026-07-07' }),
      row({ on: '2026-07-09', dir: 'move' }),
    ]
    expect(monthsOf(rows)).toEqual([1, 3, 7])
  })
})

describe('itemNames — 거래를 넣을 때 추천할 세부항목', () => {
  const rows = [
    row({ biz: '가. 운영비', item: '식비' }),
    row({ biz: '가. 운영비', item: '식비' }),
    row({ biz: '가. 운영비', item: '식비' }),
    row({ biz: '가. 운영비', item: '통신비' }),
    row({ biz: '가. 운영비', item: '간식비' }),
    row({ biz: '가. 운영비', item: '간식비' }),
    row({ biz: '다. 예배운영', item: '사례비' }),
    row({ biz: '가. 운영비', item: '' }),
    row({ biz: '가. 운영비', item: '   ' }),
    row({ dir: 'move', biz: '가. 운영비', item: '옮김' }),
  ]

  it('많이 쓴 것이 앞에 온다', () => {
    expect(itemNames(rows, '가. 운영비')).toEqual(['식비', '간식비', '통신비'])
  })

  it('사업을 안 고르면 전부 모은다', () => {
    expect(itemNames(rows)).toContain('사례비')
  })

  it('고른 사업 것만 준다 — 운영비 칸에 행사 항목을 섞지 않는다', () => {
    expect(itemNames(rows, '가. 운영비')).not.toContain('사례비')
  })

  it('빈 항목과 통장 이동은 추천하지 않는다', () => {
    const got = itemNames(rows)
    expect(got).not.toContain('')
    expect(got).not.toContain('옮김')
    expect(got.some((x) => !x.trim())).toBe(false)
  })

  it('쓴 적 없는 사업이면 빈 목록이다 — 엉뚱한 추천보다 낫다', () => {
    expect(itemNames(rows, '라. 사업비')).toEqual([])
  })

  it('같은 횟수면 이름순이다', () => {
    const r2 = [
      row({ biz: 'X', item: '나중' }),
      row({ biz: 'X', item: '가장' }),
    ]
    expect(itemNames(r2, 'X')).toEqual(['가장', '나중'])
  })
})
