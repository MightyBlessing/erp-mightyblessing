/* 자료는 전부 지어낸 것이다 — 저장소가 공개다. */

import { describe, it, expect } from 'vitest'
import { parseEvPaste, dirOf, rowKey } from './evpaste'

const TAB = (rows: string[][]) => rows.map((r) => r.join('\t')).join('\n')

describe('머리글 읽기', () => {
  it('머리글이 있으면 칸 이름으로 맞춘다 — 차례가 달라도 된다', () => {
    const t = TAB([
      ['금액', '날짜', '세부항목', '입출금'],
      ['1,200,000', '2026-05-23', '매출', '입금'],
    ])
    const r = parseEvPaste(t)
    expect(r.ok).toBe(1)
    expect(r.rows[0]).toMatchObject({
      on: '2026-05-23',
      item: '매출',
      dir: 'in',
      amt: 1_200_000,
    })
  })

  it('머리글이 없으면 정해진 차례로 읽고 그렇게 말해 준다', () => {
    const r = parseEvPaste('2026-05-23\t공연비\t소리나라\t음향\t출금\t700000')
    expect(r.ok).toBe(1)
    expect(r.rows[0]).toMatchObject({ item: '공연비', party: '소리나라', amt: 700_000 })
    expect(r.warn.join()).toContain('머리글을 못 찾아')
  })

  it('날짜만 있고 금액이 없으면 머리글로 보지 않는다', () => {
    /* 「날짜」라는 글자가 든 거래 줄을 머리글로 먹어 버리면 안 된다. */
    const r = parseEvPaste('2026-05-23\t날짜 바꾼 건\t\t\t출금\t5000')
    expect(r.ok).toBe(1)
  })
})

describe('못 읽는 줄', () => {
  const head = ['날짜', '세부항목', '거래처', '사용내역', '입출금', '금액']

  it('날짜가 아니면 안 넣는다', () => {
    const r = parseEvPaste(TAB([head, ['언젠가', '매출', '', '', '입금', '1000']]))
    expect(r.bad).toBe(1)
    expect(r.rows[0].why).toContain('날짜')
  })

  it('세부항목이 비면 안 넣는다 — 총괄에서 묶을 자리가 없다', () => {
    const r = parseEvPaste(TAB([head, ['2026-05-23', '', '', '', '출금', '1000']]))
    expect(r.rows[0].why).toContain('세부항목')
  })

  it('금액이 0이거나 글자면 안 넣는다', () => {
    const r = parseEvPaste(TAB([head, ['2026-05-23', '매출', '', '', '입금', '0']]))
    expect(r.rows[0].why).toContain('금액')
  })

  it('좋은 줄과 나쁜 줄을 따로 센다', () => {
    const r = parseEvPaste(
      TAB([
        head,
        ['2026-05-23', '매출', '', '', '입금', '1000'],
        ['합계', '', '', '', '', '1500'],
        ['2026-05-24', '공연비', '', '', '출금', '500'],
      ]),
    )
    expect([r.ok, r.bad]).toEqual([2, 1])
  })

  it('통째로 빈 줄은 잘못이 아니라 없는 줄이다', () => {
    /* 시트에서 끌면 밑에 빈 줄이 딸려 온다. 그걸 「못 읽었습니다」로
       세면 멀쩡한 붙여넣기마다 빨간 줄이 생긴다. */
    const r = parseEvPaste(
      TAB([
        head,
        ['2026-05-23', '매출', '', '', '입금', '1000'],
        ['', '', '', '', '', ''],
        ['', '', '', '', '', ''],
      ]),
    )
    expect([r.ok, r.bad]).toEqual([1, 0])
  })
})

describe('입출금 읽기', () => {
  it('들어온 돈으로 읽는 말들', () => {
    for (const s of ['입금', '수입', '매출', '받음', '+']) {
      expect(dirOf(s)).toBe('in')
    }
  })
  it('나머지는 나간 돈이다 — 비어 있어도', () => {
    expect(dirOf('출금')).toBe('out')
    expect(dirOf('')).toBe('out')
  })
})

describe('다시 붙여넣어도 두 번 안 들어간다', () => {
  const t = TAB([
    ['날짜', '세부항목', '거래처', '사용내역', '입출금', '금액'],
    ['2026-05-23', '매출', '교회', '티켓', '입금', '1,200,000'],
    ['2026-05-24', '공연비', '소리나라', '음향', '출금', '700,000'],
  ])

  it('같은 글을 두 번 읽으면 이름표가 같다', () => {
    const a = parseEvPaste(t).rows.map((r) => r.key)
    const b = parseEvPaste(t).rows.map((r) => r.key)
    expect(a).toEqual(b)
  })

  it('줄 차례가 바뀌어도 이름표는 그대로다', () => {
    const flip = TAB([
      ['날짜', '세부항목', '거래처', '사용내역', '입출금', '금액'],
      ['2026-05-24', '공연비', '소리나라', '음향', '출금', '700,000'],
      ['2026-05-23', '매출', '교회', '티켓', '입금', '1,200,000'],
    ])
    expect(new Set(parseEvPaste(flip).rows.map((r) => r.key))).toEqual(
      new Set(parseEvPaste(t).rows.map((r) => r.key)),
    )
  })

  it('금액 하나만 달라도 다른 줄이다', () => {
    const a = parseEvPaste(t).rows[0].key
    const b = parseEvPaste(t.replace('1,200,000', '1,300,000')).rows[0].key
    expect(a).not.toBe(b)
  })

  it('같은 줄이 두 번 들어 있으면 말해 준다', () => {
    const dup = t + '\n2026-05-23\t매출\t교회\t티켓\t입금\t1,200,000'
    expect(parseEvPaste(dup).warn.join()).toContain('똑같은 줄이 1개')
  })

  it('이름표는 글자가 같으면 같고 다르면 다르다', () => {
    expect(rowKey(['a', 'b'])).toBe(rowKey(['a', 'b']))
    expect(rowKey(['a', 'b'])).not.toBe(rowKey(['ab', '']))
  })
})

describe('빈 글', () => {
  it('아무것도 없으면 빈 결과다', () => {
    expect(parseEvPaste('   \n\n')).toMatchObject({ rows: [], ok: 0, bad: 0 })
  })
})
