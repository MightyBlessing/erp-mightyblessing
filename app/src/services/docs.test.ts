/* 데모 모드로 돌린다 (VITE_DEMO=1 은 vitest 설정이 아니라 아래에서 흉내).
   여기서 보는 건 하나다: 고친 뒤에 리액트가 「바뀌었다」고 알아보는가. */

import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ sb: null }))
vi.mock('./demo', () => ({
  isDemo: true,
  DEMO_UID: 'u1',
  demoMembers: [],
  demoData: {
    docs: { d1: { title: '처음' } },
    /* 읽어오면 들어올 값들. 저장이 먼저 끝나면 이게 덮으면 안 된다. */
    people: { p1: { name: '읽기가 들고 온 사람' } },
    events: { ev1: { name: '읽기가 들고 온 행사' } },
  },
}))

let docs: typeof import('./docs')

beforeAll(async () => {
  docs = await import('./docs')
})

describe('고치면 화면이 다시 그려진다', () => {
  it('put 뒤에는 byId 가 다른 물건이어야 한다', async () => {
    /* 들고 있던 Map 을 제자리에서 고치면 byId 가 그대로라,
       리액트가 「바뀐 게 없다」고 보고 화면을 안 그린다.
       저장은 됐는데 화면만 그대로 — 눌렀는데 안 된 줄 알고 또 누른다. */
    const stop = docs.subscribe('docs', () => {})
    const before = docs.getSnapshot<{ title?: string }>('docs')
    expect(before.byId.get('d1')?.title).toBe('처음')

    await docs.put('docs', 'd1', { title: '고침' })

    const after = docs.getSnapshot<{ title?: string }>('docs')
    expect(after).not.toBe(before)
    expect(after.byId).not.toBe(before.byId)
    expect(after.byId.get('d1')?.title).toBe('고침')
    stop()
  })

  it('patch 는 있던 값을 남기고 준 것만 바꾼다', async () => {
    const stop = docs.subscribe('docs', () => {})
    await docs.put('docs', 'd2', { title: '가', no: '1호' })
    const before = docs.getSnapshot<{ title?: string; no?: string }>('docs')
    await docs.patch('docs', 'd2', { title: '나' })
    const after = docs.getSnapshot<{ title?: string; no?: string }>('docs')
    expect(after.byId).not.toBe(before.byId)
    expect(after.byId.get('d2')).toEqual({ id: 'd2', title: '나', no: '1호' })
    stop()
  })

  it('지운 뒤에도 다른 물건이어야 한다', async () => {
    const stop = docs.subscribe('docs', () => {})
    await docs.put('docs', 'd3', { title: '지울 것' })
    const before = docs.getSnapshot('docs')
    await docs.remove('docs', 'd3')
    const after = docs.getSnapshot('docs')
    expect(after.byId).not.toBe(before.byId)
    expect(after.byId.has('d3')).toBe(false)
    stop()
  })

  it('구독자에게 알림이 간다', async () => {
    let n = 0
    const stop = docs.subscribe('docs', () => {
      n++
    })
    const was = n
    await docs.put('docs', 'd4', { title: '새것' })
    expect(n).toBeGreaterThan(was)
    stop()
  })

  it('안 바뀌었으면 같은 물건을 그대로 돌려준다', () => {
    /* 이쪽도 중요하다 — 부를 때마다 새 물건을 만들면
       리액트가 끝없이 다시 그린다. */
    const stop = docs.subscribe('docs', () => {})
    expect(docs.getSnapshot('docs')).toBe(docs.getSnapshot('docs'))
    stop()
  })
})

describe('처음 읽어오는 중에 저장하면', () => {
  it('뒤늦게 도착한 읽기가 방금 저장한 줄을 덮지 않는다', async () => {
    /* 구독(=읽어오기 시작)보다 저장이 먼저 끝날 수 있다. 읽기는 왕복이
       한 번 있고 저장은 메모리부터 고치기 때문이다. 그때 나중에 도착한
       읽기가 통째로 덮으면, DB 에는 들어갔는데 화면에서만 사라진다.
       realtime 도 못 살린다 — 아직 안 읽어온 collection 의 알림은
       반쪽이라 버리게 돼 있다. 새로고침해야 보인다. */
    await docs.put('people', 'p1', { name: '읽기보다 먼저 들어간 사람' })

    const stop = docs.subscribe('people', () => {})

    const s = docs.getSnapshot<{ name?: string }>('people')
    expect(s.byId.get('p1')?.name).toBe('읽기보다 먼저 들어간 사람')
    stop()
  })

  it('읽어오는 중에 지운 줄은 되살아나지 않는다', async () => {
    await docs.remove('events', 'ev1')
    const stop = docs.subscribe('events', () => {})
    expect(docs.getSnapshot('events').byId.has('ev1')).toBe(false)
    stop()
  })
})
