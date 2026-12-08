import { describe, expect, it } from 'vitest'
import { tableTsv, TABLE_HEAD } from './copy'
import type { EventMember } from '../../types/db'

const nums = {
  rate: 150_000,
  alloc: [140_000, 80_000],
  workedCount: 2,
  dayTotal: 300_000,
  prepTotal: 220_000,
  payTotal: 520_000,
}

const ms: EventMember[] = [
  { n: '팀원 A', p: '리허설 일정 조율', r: '현장 진행', days: 1, memo: '' },
  { n: '팀원 B', p: '출연진 섭외', r: '현장 접수', days: 1, memo: '차량 지원' },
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
    expect(r[1].slice(5)).toEqual(['150000', '140000', '290000'])
    expect(r[2].slice(5)).toEqual(['150000', '80000', '230000'])
  })

  it('줄여서 지급할 때는 줄인 뒤 금액을 넣는다', () => {
    /* 표에는 「→ 278,846원」이 보이는데 복사하면 290,000원이 나오면,
       둘 중 어느 쪽으로 공문을 쓸지 아무도 모른다. */
    const cut = { ...nums, alloc: [128_846, 71_154] }
    const r = rows(tableTsv(ms, cut))
    expect(r[1][6]).toBe('128846')
    expect(r[1][7]).toBe('278846')
  })

  it('안 적은 칸은 빈칸으로 둔다', () => {
    const r = rows(tableTsv([{ n: '아무개' }], { ...nums, alloc: [0] }))
    expect(r[1]).toEqual(['아무개', '', '', '0', '', '0', '0', '0'])
  })

  it('칸 수가 모든 줄에서 같다', () => {
    /* 한 줄만 칸이 모자라면 엑셀에서 그 줄부터 밀린다. */
    for (const r of rows(tableTsv(ms, nums))) expect(r.length).toBe(TABLE_HEAD.length)
  })
})
