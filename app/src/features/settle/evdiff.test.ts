/* 결재가 도는 동안 무엇이 바뀌었는지를 제대로 집어내는가.

   확인을 누른 팀원이 본 숫자와 지급되는 숫자가 다를 수 있다.
   「팀원이 바뀌었습니다」 한 줄로 뭉뚱그리면 누구 돈이 움직였는지
   알 수 없다 — 그게 이 파일이 막는 것이다.

   자료는 전부 지어낸 것이다 — 저장소가 공개다. */

import { describe, expect, it } from 'vitest'
import { diffLine, evDiff, moneyHit } from './evdiff'
import type { MbEvent } from '../../types/db'

const ev = (p: Partial<MbEvent>): Partial<MbEvent> => ({
  name: '성탄 공연',
  on: '2026-12-20',
  members: [],
  ...p,
})

describe('evDiff', () => {
  it('안 바뀌었으면 빈 손으로 돌아온다', () => {
    expect(evDiff(ev({}), ev({}))).toEqual([])
  })

  it('돈 칸은 원 단위로 보여준다', () => {
    const d = evDiff(ev({ rev: 1000000 }), ev({ rev: 1500000 }))
    expect(d).toHaveLength(1)
    expect(d[0].l).toBe('수입')
    expect(d[0].from).toBe('1,000,000원')
    expect(d[0].to).toBe('1,500,000원')
  })

  it('비어 있던 칸은 「비어 있음」으로 적는다', () => {
    const d = evDiff(ev({}), ev({ tax: 50000 }))
    expect(d[0].from).toBe('비어 있음')
    expect(d[0].to).toBe('50,000원')
  })

  it('잔여액 산출 방식은 우리말로 적는다', () => {
    const d = evDiff(ev({ mode: 'direct' }), ev({ mode: 'calc' }))
    expect(d[0].from).toBe('직접 입력')
    expect(d[0].to).toBe('수입 − 운영비 − 세금')
  })

  /* 메모나 슬랙 채널까지 남기면 정작 돈이 묻힌다. */
  it('이름표가 없는 칸은 이력에 안 남는다', () => {
    expect(evDiff(ev({ memo: '가' }), ev({ memo: '나' }))).toEqual([])
    expect(evDiff(ev({ slackCh: '#a' }), ev({ slackCh: '#b' }))).toEqual([])
  })

  it('둘 다 없는 칸은 건드린 적이 없다', () => {
    expect(evDiff(ev({}), ev({}))).toEqual([])
  })
})

describe('팀원 줄', () => {
  const A = { n: '이팀원', fix: 150000, r: '정상 참석' }
  const B = { n: '박팀원', fix: 100000 }

  it('누구 돈이 움직였는지 이름을 적는다', () => {
    const d = evDiff(
      ev({ members: [A] }),
      ev({ members: [{ ...A, fix: 200000 }] }),
    )
    expect(d).toHaveLength(1)
    expect(d[0].l).toBe('이팀원 · 사례비')
    expect(d[0].from).toBe('150,000원')
    expect(d[0].to).toBe('200,000원')
  })

  it('한 사람의 여러 칸이 바뀌면 줄도 여럿이다', () => {
    const d = evDiff(
      ev({ members: [A] }),
      ev({ members: [{ ...A, fix: 200000, r: '부분 참석' }] }),
    )
    expect(d.map((x) => x.l)).toEqual(['이팀원 · 사례비', '이팀원 · 당일 역할'])
  })

  it('팀원이 늘고 주는 것도 남는다', () => {
    const add = evDiff(ev({ members: [A] }), ev({ members: [A, B] }))
    expect(add[0].l).toBe('팀원 추가')
    expect(add[0].to).toBe('박팀원')

    const del = evDiff(ev({ members: [A, B] }), ev({ members: [A] }))
    expect(del[0].l).toBe('팀원 삭제')
    expect(del[0].from).toBe('박팀원')
  })

  /* 원천세를 껐다 켰다 하면 지급명세서에서 사람이 들어오고 나간다. */
  it('원천세를 껐다 켠 것도 돈 이야기다', () => {
    const d = evDiff(
      ev({ members: [A] }),
      ev({ members: [{ ...A, nowh: true }] }),
    )
    expect(d[0].l).toBe('이팀원 · 원천세')
    expect(d[0].from).toBe('붙음')
    expect(d[0].to).toBe('안 붙음')
    expect(moneyHit(d)).toBe(true)
  })

  it('이름이 없으면 몇 번째 사람인지로 부른다', () => {
    const d = evDiff(ev({ members: [{ fix: 1 }] }), ev({ members: [{ fix: 2 }] }))
    expect(d[0].l).toBe('팀원 1 · 사례비')
  })
})

describe('moneyHit · diffLine', () => {
  it('장소만 바뀐 것은 돈 이야기가 아니다', () => {
    const d = evDiff(ev({ place: '가' }), ev({ place: '나' }))
    expect(moneyHit(d)).toBe(false)
  })

  it('한 줄로 읽을 수 있게 모은다', () => {
    const d = evDiff(ev({ rev: 100 }), ev({ rev: 200, place: '새 장소' }))
    expect(diffLine(d)).toBe('장소 비어 있음 → 새 장소 · 수입 100원 → 200원')
  })
})
