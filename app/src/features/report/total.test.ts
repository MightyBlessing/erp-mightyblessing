/* 자료는 전부 지어낸 것이다. 저장소가 공개라 실제 장부를 넣지 않는다.
   모양만 시트와 같게 두면 총괄이 맞는지는 똑같이 확인된다. */

import { describe, it, expect } from 'vitest'
import {
  totalOf, rowMonth, lastMonth, splitItem, NO_ITEM,
  rowYear, ledgerYears, defaultYear, ofYear,
} from './total'
import type { LedRowFull } from '../acct/ledger'

const BIZ = ['가. 운영비', '나. 컨테이너', '다. 예배운영', '라. 사업비']

let n = 0
function row(p: Partial<LedRowFull>): LedRowFull {
  return {
    id: 'r' + ++n,
    on: '2026-01-01',
    dir: 'in',
    amt: 0,
    bank: 'b1',
    ...p,
  } as LedRowFull
}

describe('rowMonth', () => {
  it('귀속 월이 있으면 그것을 쓴다', () => {
    expect(rowMonth(row({ on: '2026-03-12', ym: 4 }))).toBe(4)
  })

  it('귀속 월이 없으면 날짜의 달로 본다', () => {
    expect(rowMonth(row({ on: '2026-03-12' }))).toBe(3)
  })

  it('1~12 밖의 값은 날짜로 되돌아간다', () => {
    expect(rowMonth(row({ on: '2026-03-12', ym: 0 }))).toBe(3)
    expect(rowMonth(row({ on: '2026-03-12', ym: 13 }))).toBe(3)
  })

  it('날짜도 귀속 월도 없으면 0 이다', () => {
    expect(rowMonth(row({ on: '' as never }))).toBe(0)
  })
})

describe('totalOf', () => {
  it('사업과 달로 나눠 담는다', () => {
    const t = totalOf(
      [
        row({ biz: '가. 운영비', ym: 1, dir: 'in', amt: 1000 }),
        row({ biz: '가. 운영비', ym: 1, dir: 'out', amt: 400 }),
        row({ biz: '가. 운영비', ym: 2, dir: 'out', amt: 250 }),
        row({ biz: '다. 예배운영', ym: 2, dir: 'in', amt: 5000 }),
      ],
      BIZ,
    )
    const op = t.biz.find((b) => b.biz === '가. 운영비')!
    expect(op.inSum[0]).toBe(1000)
    expect(op.outSum[0]).toBe(400)
    expect(op.net[0]).toBe(600)
    expect(op.net[1]).toBe(-250)
    expect(op.netAll).toBe(350)

    const wo = t.biz.find((b) => b.biz === '다. 예배운영')!
    expect(wo.net[1]).toBe(5000)
  })

  it('목록에 있는 사업은 거래가 없어도 줄이 남는다', () => {
    const t = totalOf([row({ biz: '가. 운영비', ym: 1, amt: 10 })], BIZ)
    expect(t.biz.map((b) => b.biz)).toEqual(BIZ)
  })

  it('목록에 없는 사업은 뒤에 붙는다', () => {
    const t = totalOf([row({ biz: '마. 새사업', ym: 1, amt: 10 })], BIZ)
    expect(t.biz.map((b) => b.biz)).toEqual([...BIZ, '마. 새사업'])
  })

  it('사업이 비어 있으면 따로 모으고 세어 둔다', () => {
    const t = totalOf([row({ ym: 1, amt: 10 }), row({ ym: 2, amt: 20 })], BIZ)
    expect(t.noBiz).toBe(2)
    expect(t.biz.find((b) => b.biz === '(사업 없음)')!.netAll).toBe(30)
  })

  /* 이동을 세면 들어온 돈과 나간 돈이 둘 다 부풀어 오른다.
     통장 사이를 오갔을 뿐 기관 밖으로 나간 돈이 아니다. */
  it('통장 이동은 안 센다', () => {
    const t = totalOf(
      [
        row({ biz: '가. 운영비', ym: 1, dir: 'in', amt: 1000 }),
        row({ biz: '가. 운영비', ym: 1, dir: 'move', amt: 900, to: 'b2' }),
      ],
      BIZ,
    )
    expect(t.inAll).toBe(1000)
    expect(t.outAll).toBe(0)
    expect(t.netAll).toBe(1000)
  })

  it('달이 없는 줄은 빼고 센다', () => {
    const t = totalOf(
      [
        row({ biz: '가. 운영비', ym: 1, amt: 100 }),
        row({ biz: '가. 운영비', on: '' as never, amt: 999 }),
      ],
      BIZ,
    )
    expect(t.inAll).toBe(100)
  })

  it('월 누계는 1 월부터 쌓아 올린다', () => {
    const t = totalOf(
      [
        row({ biz: '가. 운영비', ym: 1, dir: 'in', amt: 1000 }),
        row({ biz: '가. 운영비', ym: 2, dir: 'out', amt: 300 }),
        row({ biz: '가. 운영비', ym: 4, dir: 'out', amt: 200 }),
      ],
      BIZ,
    )
    expect(t.net.slice(0, 5)).toEqual([1000, -300, 0, -200, 0])
    expect(t.running.slice(0, 5)).toEqual([1000, 700, 700, 500, 500])
    /* 마지막 달의 누계가 통째로 더한 값과 같아야 한다. */
    expect(t.running[11]).toBe(t.netAll)
  })

  /* 시트의 월 누계는 이월금액에서 출발한다. 그래야 마지막 달 누계가
     통장 잔액 합계와 같아지고, 그게 장부와 통장이 맞는지 보는 눈이 된다. */
  it('월 누계는 이월금액에서 출발한다', () => {
    const rows = [
      row({ biz: '가. 운영비', ym: 1, dir: 'out', amt: 300 }),
      row({ biz: '가. 운영비', ym: 2, dir: 'in', amt: 100 }),
    ]
    const t = totalOf(rows, BIZ, 1000)
    expect(t.opening).toBe(1000)
    expect(t.running.slice(0, 3)).toEqual([700, 800, 800])
    /* 마지막 달 누계 = 이월 + 한 해 수지 */
    expect(t.running[11]).toBe(1000 + t.netAll)
  })

  it('이월을 안 주면 0 에서 출발한다', () => {
    const t = totalOf([row({ biz: '가. 운영비', ym: 1, dir: 'in', amt: 50 })], BIZ)
    expect(t.opening).toBe(0)
    expect(t.running[0]).toBe(50)
  })

  it('빈 장부에서도 터지지 않는다', () => {
    const t = totalOf([], BIZ)
    expect(t.netAll).toBe(0)
    expect(t.running.every((x) => x === 0)).toBe(true)
    expect(lastMonth(t)).toBe(0)
  })

  it('값이 있는 마지막 달을 알려준다', () => {
    const t = totalOf(
      [
        row({ biz: '가. 운영비', ym: 1, amt: 10 }),
        row({ biz: '다. 예배운영', ym: 7, amt: 10 }),
      ],
      BIZ,
    )
    expect(lastMonth(t)).toBe(7)
  })

  /* 시트 총괄이 날짜가 아니라 월별 칸으로 묶는다는 것을 지키는 줄.
     이게 깨지면 ERP 와 시트 숫자가 조용히 어긋난다. */
  it('날짜가 아니라 귀속 월로 묶는다', () => {
    const t = totalOf(
      [
        /* 4 월 행사비인데 3 월에 미리 나갔다 */
        row({ biz: '다. 예배운영', on: '2026-03-12', ym: 4, dir: 'out', amt: 700 }),
        /* 정산은 6 월에 들어왔다 */
        row({ biz: '다. 예배운영', on: '2026-06-03', ym: 4, dir: 'in', amt: 1000 }),
      ],
      BIZ,
    )
    const wo = t.biz.find((b) => b.biz === '다. 예배운영')!
    expect(wo.net[3]).toBe(300)
    expect(wo.net[2]).toBe(0)
    expect(wo.net[5]).toBe(0)
  })

  it('사업 넷이 섞여도 합계와 누계가 맞는다', () => {
    const rows: LedRowFull[] = [
      row({ biz: '가. 운영비', ym: 1, dir: 'in', amt: 500 }),
      row({ biz: '가. 운영비', ym: 1, dir: 'out', amt: 200 }),
      row({ biz: '나. 컨테이너', ym: 1, dir: 'out', amt: 60 }),
      row({ biz: '다. 예배운영', ym: 2, dir: 'in', amt: 240 }),
      row({ biz: '다. 예배운영', ym: 2, dir: 'out', amt: 120 }),
      row({ biz: '라. 사업비', ym: 2, dir: 'in', amt: 550 }),
      row({ biz: '라. 사업비', ym: 2, dir: 'out', amt: 550 }),
    ]
    const t = totalOf(rows, BIZ)
    expect(t.net[0]).toBe(240)
    expect(t.net[1]).toBe(120)
    expect(t.inAll).toBe(1290)
    expect(t.outAll).toBe(930)
    expect(t.netAll).toBe(360)
    expect(t.running[1]).toBe(360)
  })
})

describe('세부항목', () => {
  it('사업 밑으로 세부항목을 쪼갠다', () => {
    const t = totalOf(
      [
        row({ biz: '가. 운영비', item: '월세', ym: 1, dir: 'out', amt: 600 }),
        row({ biz: '가. 운영비', item: '월세', ym: 2, dir: 'out', amt: 600 }),
        row({ biz: '가. 운영비', item: '통신비', ym: 1, dir: 'out', amt: 33 }),
      ],
      BIZ,
    )
    const op = t.biz.find((b) => b.biz === '가. 운영비')!
    const rent = op.items.find((i) => i.item === '월세')!
    expect(rent.outAll).toBe(1200)
    expect(rent.net[0]).toBe(-600)
    expect(op.items.find((i) => i.item === '통신비')!.outAll).toBe(33)
  })

  it('세부항목을 다 더하면 사업 합계와 같다', () => {
    const t = totalOf(
      [
        row({ biz: '라. 사업비', item: '대행정산', ym: 3, dir: 'in', amt: 900 }),
        row({ biz: '라. 사업비', item: '대행정산', ym: 3, dir: 'out', amt: 800 }),
        row({ biz: '라. 사업비', item: '인적정산', ym: 3, dir: 'out', amt: 50 }),
        row({ biz: '라. 사업비', item: '인적정산', ym: 4, dir: 'in', amt: 20 }),
      ],
      BIZ,
    )
    const biz = t.biz.find((b) => b.biz === '라. 사업비')!
    for (let k = 0; k < 12; k++) {
      const s = biz.items.reduce((a, i) => a + i.net[k], 0)
      expect(s).toBe(biz.net[k])
    }
    expect(biz.items.reduce((a, i) => a + i.inAll, 0)).toBe(biz.inAll)
    expect(biz.items.reduce((a, i) => a + i.outAll, 0)).toBe(biz.outAll)
  })

  it('세부항목이 비면 「(세부항목 없음)」으로 모으고 맨 뒤에 둔다', () => {
    const t = totalOf(
      [
        row({ biz: '가. 운영비', item: '월세', ym: 1, dir: 'out', amt: 600 }),
        row({ biz: '가. 운영비', ym: 1, dir: 'out', amt: 10 }),
        row({ biz: '가. 운영비', item: '  ', ym: 2, dir: 'out', amt: 5 }),
      ],
      BIZ,
    )
    const op = t.biz.find((b) => b.biz === '가. 운영비')!
    expect(op.items[op.items.length - 1].item).toBe(NO_ITEM)
    expect(op.items.find((i) => i.item === NO_ITEM)!.outAll).toBe(15)
  })

  it('통장 이동은 세부항목에도 안 센다', () => {
    const t = totalOf(
      [
        row({ biz: '가. 운영비', item: '기타회비', ym: 1, dir: 'move', amt: 1000 }),
        row({ biz: '가. 운영비', item: '기타회비', ym: 1, dir: 'in', amt: 7 }),
      ],
      BIZ,
    )
    const it = t.biz.find((b) => b.biz === '가. 운영비')!.items
    expect(it).toHaveLength(1)
    expect(it[0].inAll).toBe(7)
  })

  it('이름순으로 늘어놓는다', () => {
    const t = totalOf(
      [
        row({ biz: '나. 컨테이너', item: '월세', ym: 1, dir: 'out', amt: 1 }),
        row({ biz: '나. 컨테이너', item: '관리비', ym: 1, dir: 'out', amt: 1 }),
        row({ biz: '나. 컨테이너', item: '자재비', ym: 1, dir: 'out', amt: 1 }),
      ],
      BIZ,
    )
    const names = t.biz.find((b) => b.biz === '나. 컨테이너')!.items.map((i) => i.item)
    expect(names).toEqual(['관리비', '월세', '자재비'])
  })
})

describe('행사별 묶음', () => {
  /* 시트의 「다. 예배운영」 탭은 행사명으로 묶고 그 밑에 매출·공연비
     같은 항목을 단다. 장부에는 한 칸에 붙어 들어온다. */
  it('마지막 밑줄에서 행사와 항목으로 끊는다', () => {
    expect(splitItem('260424_THESENT26_매출')).toEqual([
      '260424_THESENT26',
      '매출',
    ])
    expect(splitItem('LT_경비(매입)')).toEqual(['LT', '경비(매입)'])
    expect(splitItem('기타회비')).toBe(null)
    expect(splitItem('_앞이빈것')).toBe(null)
    expect(splitItem('뒤가빈것_')).toBe(null)
  })

  it('같은 행사의 항목이 한 묶음으로 선다', () => {
    const t = totalOf(
      [
        row({ biz: '다. 예배운영', item: '260101_가행사_매출', ym: 1, dir: 'in', amt: 900 }),
        row({ biz: '다. 예배운영', item: '260101_가행사_공연비', ym: 1, dir: 'out', amt: 400 }),
        row({ biz: '다. 예배운영', item: '260101_가행사_운영비', ym: 2, dir: 'out', amt: 100 }),
        row({ biz: '다. 예배운영', item: '260202_나행사_매출', ym: 2, dir: 'in', amt: 300 }),
      ],
      BIZ,
    )
    const g = t.biz.find((b) => b.biz === '다. 예배운영')!.groups
    expect(g.map((x) => x.group)).toEqual(['260101_가행사', '260202_나행사'])
    expect(g[0].items.map((x) => x.item)).toEqual(['공연비', '매출', '운영비'])
    expect(g[0].inAll).toBe(900)
    expect(g[0].outAll).toBe(500)
    expect(g[0].netAll).toBe(400)
    expect(g[0].net[0]).toBe(500)
    expect(g[0].net[1]).toBe(-100)
  })

  it('묶음을 다 더하면 사업 합계와 같다', () => {
    const t = totalOf(
      [
        row({ biz: '다. 예배운영', item: '260101_가행사_매출', ym: 1, dir: 'in', amt: 900 }),
        row({ biz: '다. 예배운영', item: '260101_가행사_공연비', ym: 1, dir: 'out', amt: 400 }),
        row({ biz: '다. 예배운영', item: '260202_나행사_매출', ym: 2, dir: 'in', amt: 300 }),
        row({ biz: '다. 예배운영', item: '기타', ym: 3, dir: 'out', amt: 50 }),
      ],
      BIZ,
    )
    const b = t.biz.find((x) => x.biz === '다. 예배운영')!
    for (let k = 0; k < 12; k++) {
      expect(b.groups.reduce((a, g) => a + g.net[k], 0)).toBe(b.net[k])
    }
    expect(b.groups.reduce((a, g) => a + g.inAll, 0)).toBe(b.inAll)
  })

  it('밑줄 없는 항목은 자식 없이 혼자 선다', () => {
    const t = totalOf(
      [row({ biz: '가. 운영비', item: '기타회비', ym: 1, dir: 'in', amt: 7 })],
      BIZ,
    )
    const g = t.biz.find((b) => b.biz === '가. 운영비')!.groups
    expect(g).toHaveLength(1)
    expect(g[0].group).toBe('기타회비')
    expect(g[0].items).toEqual([])
    expect(g[0].inAll).toBe(7)
  })
})

describe('해', () => {
  it('보통은 날짜의 해다', () => {
    expect(rowYear(row({ on: '2026-07-01' }))).toBe('2026')
    expect(rowYear(row({ on: '2026-07-01', ym: 5 }))).toBe('2026')
  })

  it('12 월 몫을 1 월에 이체했으면 작년이다', () => {
    expect(rowYear(row({ on: '2027-01-05', ym: 12 }))).toBe('2026')
    expect(rowYear(row({ on: '2027-02-28', ym: 11 }))).toBe('2026')
  })

  it('1 월 몫을 12 월에 미리 보냈으면 다음 해다', () => {
    expect(rowYear(row({ on: '2026-12-28', ym: 1 }))).toBe('2027')
  })

  it('날짜가 없으면 빈 글자다', () => {
    expect(rowYear(row({ on: '' as never }))).toBe('')
  })

  it('해 목록은 나중 해가 먼저다', () => {
    const rows = [
      row({ on: '2026-03-01' }),
      row({ on: '2027-03-01' }),
      row({ on: '2026-09-01' }),
      row({ on: '' as never }),
    ]
    expect(ledgerYears(rows)).toEqual(['2027', '2026'])
  })

  it('그 해 줄만 거른다 — 넘나드는 줄도 제자리로 간다', () => {
    const rows = [
      row({ on: '2026-03-01' }),
      row({ on: '2027-01-05', ym: 12 }),
      row({ on: '2027-03-01' }),
    ]
    expect(ofYear(rows, '2026').length).toBe(2)
    expect(ofYear(rows, '2027').length).toBe(1)
  })

  it('처음에는 올해를 연다 — 올해 줄이 없으면 가장 나중 해', () => {
    const now = String(new Date().getFullYear())
    expect(defaultYear([row({ on: now + '-05-01' }), row({ on: '2019-05-01' })])).toBe(now)
    expect(defaultYear([row({ on: '2019-05-01' }), row({ on: '2021-05-01' })])).toBe('2021')
    expect(defaultYear([])).toBe(now)
  })
})
