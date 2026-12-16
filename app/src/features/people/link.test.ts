import { describe, it, expect } from 'vitest'
import {
  linkCount,
  linkRows,
  membersNotInPeople,
  namesNotInPeople,
  sameHuman,
  type PersonFull,
} from './link'
import type { Member } from '../../types/db'

const P = (id: string, name: string, uid?: string): PersonFull =>
  ({ id, name, ...(uid ? { uid } : {}) }) as PersonFull

const M = (uid: string, name: string): Member => ({ uid, name, email: uid + '@x.kr' })

function mapOf<T extends { id?: string; uid?: string }>(xs: T[]): Record<string, T> {
  return Object.fromEntries(xs.map((x) => [x.id ?? x.uid, x])) as Record<string, T>
}

describe('sameHuman', () => {
  it('같은 글자면 같은 사람', () => {
    expect(sameHuman('가나', '가나')).toBe(true)
  })
  it('성을 뗀 이름이 뒤에 붙어 있으면 같은 사람으로 본다', () => {
    expect(sameHuman('가나다', '나다')).toBe(true)
  })
  it('앞이 같고 뒤가 다르면 다른 사람', () => {
    expect(sameHuman('가나다', '가나')).toBe(false)
  })
  it('한 글자는 너무 흔해서 안 본다', () => {
    expect(sameHuman('가나', '나')).toBe(false)
  })
  it('빈 이름은 아무와도 안 맞는다', () => {
    expect(sameHuman('', '가나')).toBe(false)
  })
})

describe('linkRows', () => {
  it('uid 가 있으면 이어진 것으로 센다', () => {
    const r = linkRows(mapOf([P('p1', '가나다', 'u1')]), mapOf([M('u1', '가나다')]))
    expect(r[0].uid).toBe('u1')
    expect(r[0].guess).toBe('')
  })

  it('이름이 비슷한 계정 하나면 추천한다', () => {
    const r = linkRows(mapOf([P('p1', '나다')]), mapOf([M('u1', '가나다')]))
    expect(r[0].uid).toBe('')
    expect(r[0].guess).toBe('u1')
  })

  it('이미 다른 사람이 쓰는 계정은 추천하지 않는다', () => {
    const r = linkRows(
      mapOf([P('p1', '가나다', 'u1'), P('p2', '나다')]),
      mapOf([M('u1', '가나다')]),
    )
    expect(r.find((x) => x.p.id === 'p2')!.guess).toBe('')
  })

  it('한 계정을 두 사람이 가리키면 둘 다 추천을 거둔다', () => {
    const r = linkRows(mapOf([P('p1', '나다'), P('p2', '나다')]), mapOf([M('u1', '가나다')]))
    expect(r.map((x) => x.guess)).toEqual(['', ''])
  })

  it('없는 계정을 가리키고 있으면 끊긴 것으로 표시한다', () => {
    const r = linkRows(mapOf([P('p1', '가나다', 'uX')]), mapOf([M('u1', '가나다')]))
    expect(r[0].uid).toBe('')
    expect(r[0].dead).toBe(true)
  })

  it('이름 순으로 돌려준다', () => {
    const r = linkRows(mapOf([P('p1', '하나'), P('p2', '가나')]), {})
    expect(r.map((x) => x.p.name)).toEqual(['가나', '하나'])
  })
})

describe('linkCount', () => {
  it('이어진 수와 안 이어진 수를 센다', () => {
    const c = linkCount(
      linkRows(
        mapOf([P('p1', '가나다', 'u1'), P('p2', '라마바'), P('p3', '마바')]),
        mapOf([M('u1', '가나다'), M('u2', '사마바')]),
      ),
    )
    expect(c.all).toBe(3)
    expect(c.linked).toBe(1)
    expect(c.unlinked).toBe(2)
    /* 「마바」는 「사마바」로 추천, 「라마바」는 아무와도 안 맞는다 */
    expect(c.guess).toBe(1)
  })
})

describe('membersNotInPeople', () => {
  it('명부에 아예 없는 계정만 돌려준다', () => {
    const out = membersNotInPeople(
      mapOf([P('p1', '가나다', 'u1'), P('p2', '마바')]),
      mapOf([M('u1', '가나다'), M('u2', '사마바'), M('u3', '아자차')]),
    )
    /* u2 는 「마바」와 이름이 비슷하니 새로 만들 게 아니라 이어야 한다 */
    expect(out.map((m) => m.uid)).toEqual(['u3'])
  })
})

describe('namesNotInPeople', () => {
  it('정산표에만 있는 이름을 센다', () => {
    const out = namesNotInPeople(
      [
        { members: [{ n: '가나' }, { n: '다라', pid: 'p1' }] },
        { members: [{ n: '가나' }, { n: '' }] },
      ],
      mapOf([P('p1', '다라')]),
    )
    expect(out).toEqual([{ n: '가나', c: 2 }])
  })

  it('명부에 같은 이름이 있으면 빼고 센다', () => {
    const out = namesNotInPeople([{ members: [{ n: '가나' }] }], mapOf([P('p9', '가나')]))
    expect(out).toEqual([])
  })
})
