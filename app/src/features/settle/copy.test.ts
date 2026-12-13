import { describe, expect, it } from 'vitest'
import { tableTsv, TABLE_HEAD } from './copy'
import { compute } from './compute'
import type { EventMember } from '../../types/db'

const nums = {
  dayPay: [150_000, 150_000],
  alloc: [140_000, 80_000],
  workedCount: 2,
  dayTotal: 300_000,
  prepTotal: 220_000,
  payTotal: 520_000,
}

const ms: EventMember[] = [
  { n: '팀원 A', p: '리허설 일정 조율', r: '현장 진행', days: 1 },
  { n: '팀원 B', p: '출연진 섭외', r: '현장 접수', days: 1 },
]

const rows = (t: string) => t.split('\n').map((l) => l.split('\t'))

describe('표 복사', () => {
  it('머리줄이 화면의 칸 순서와 같다', () => {
    /* 순서가 어긋나면 붙여넣은 쪽에서 이름 칸에 금액이 들어간다. */
    expect(rows(tableTsv(ms, nums))[0]).toEqual(TABLE_HEAD)
  })

  it('사람 수만큼 줄이 나오고 마지막은 합계', () => {
    const r = rows(tableTsv(ms, nums))
    expect(r.length).toBe(1 + 2 + 1)
    expect(r[3][0]).toBe('합계')
  })

  it('지급액은 당일 일급과 준비 사례비의 합이다', () => {
    const r = rows(tableTsv(ms, nums))
    expect(r[1].slice(4)).toEqual(['150000', '140000', '290000'])
    expect(r[2].slice(4)).toEqual(['150000', '80000', '230000'])
  })

  it('줄여서 지급할 때는 줄인 뒤 금액을 넣는다', () => {
    /* 표에는 「→ 278,846원」이 보이는데 복사하면 290,000원이 나오면,
       둘 중 어느 쪽으로 공문을 쓸지 아무도 모른다. */
    const cut = { ...nums, alloc: [128_846, 71_154] }
    const r = rows(tableTsv(ms, cut))
    expect(r[1][5]).toBe('128846')
    expect(r[1][6]).toBe('278846')
  })

  it('안 적은 칸은 빈칸으로 둔다', () => {
    const r = rows(tableTsv([{ n: '아무개' }], { ...nums, dayPay: [0], alloc: [0] }))
    expect(r[1]).toEqual(['아무개', '', '', '0', '0', '0', '0'])
  })

  it('칸 수가 모든 줄에서 같다', () => {
    /* 한 줄만 칸이 모자라면 엑셀에서 그 줄부터 밀린다. */
    for (const r of rows(tableTsv(ms, nums))) expect(r.length).toBe(TABLE_HEAD.length)
  })
})

describe('부분·예외 참석이 섞인 행사', () => {
  /* 일급은 등급마다 단가가 다르다 — 정상 15만, 부분 10만, 예외 5만.
     모든 날을 정상으로 치면 실제로 이체한 적 없는 금액이 공문에 실린다. */
  const mixed: EventMember[] = [
    { n: '가', p: '대본', r: '진행', days: 2 },
    { n: '나', p: '소품', r: '접수', days: 1, d2: 1 },
    { n: '다', p: '차량', r: '지원', d3: 2 },
  ]
  const ev = {
    mode: 'net',
    net: 10_000_000,
    ratio: 100,
    rate: 150_000,
    rate2: 100_000,
    rate3: 50_000,
    members: mixed,
  }

  it('사람마다 등급별 단가로 일급을 적는다', () => {
    const r = rows(tableTsv(mixed, compute(ev)))
    /* 가: 15만 × 2 = 30만 */
    expect(r[1].slice(3, 5)).toEqual(['2', '300000'])
    /* 나: 15만 + 10만 = 25만. 일수 × 15만으로 세면 30만이 된다. */
    expect(r[2].slice(3, 5)).toEqual(['2', '250000'])
    /* 다: 5만 × 2 = 10만. 일수 × 15만으로 세면 30만 — 3배다. */
    expect(r[3].slice(3, 5)).toEqual(['2', '100000'])
  })

  it('합계가 사람별 일급의 합과 같다', () => {
    const c = compute(ev)
    const r = rows(tableTsv(mixed, c))
    expect(r[4][4]).toBe(String(300_000 + 250_000 + 100_000))
    expect(c.dayTotal).toBe(650_000)
    /* 옛 방식(일수 × 정상 단가)이었다면 6일 × 15만 = 90만이 나왔다. */
    expect(c.dayTotal).not.toBe(c.workedCount * c.rate)
  })

  it('화면이 쓰는 숫자와 복사한 표가 같다', () => {
    /* 화면은 c.dayPay[i] 를 그린다. 표가 다른 식으로 세면
       공문과 화면 중 어느 쪽이 맞는지 아무도 모른다. */
    const c = compute(ev)
    const r = rows(tableTsv(mixed, c))
    mixed.forEach((_m, i) => {
      expect(r[i + 1][4]).toBe(String(c.dayPay[i]))
      expect(r[i + 1][6]).toBe(String(c.dayPay[i] + c.alloc[i]))
    })
  })
})
