/* 데모 모드로 돌린다 (VITE_DEMO=1 은 vitest 설정이 아니라 아래에서 흉내).
   여기서 보는 건 하나다: 고친 뒤에 리액트가 「바뀌었다」고 알아보는가. */

import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ sb: null }))
vi.mock('./demo', () => ({
  isDemo: true,
  DEMO_UID: 'u1',
  demoMembers: [],
  demoData: { docs: { d1: { title: '처음' } } },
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
