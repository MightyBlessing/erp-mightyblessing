import { describe, it, expect } from 'vitest'
import {
  notifsFor,
  recipients,
  shortTime,
  staleNotifs,
  unreadCount,
  type NotifRow,
} from './notif'
import { docNotifs } from './docs/notify'
import type { Doc } from './docs/doc'

const n = (o: Partial<NotifRow>): NotifRow =>
  ({ id: 'n1', to: ['me'], text: '', by: 'other', at: '2026-12-01T00:00:00Z', ...o }) as NotifRow

describe('받을 사람 추리기', () => {
  it('나 자신은 빼고, 같은 사람은 한 번만', () => {
    expect(recipients(['a', 'me', 'a', 'b'], 'me')).toEqual(['a', 'b'])
  })
  it('나 혼자 남으면 아무에게도 안 보낸다', () => {
    expect(recipients(['me'], 'me')).toBeNull()
    expect(recipients([], 'me')).toBeNull()
  })
  it("'*' 는 그대로 모두에게", () => {
    expect(recipients('*', 'me')).toBe('*')
  })
})

describe('내 알림', () => {
  const rows = [
    n({ id: '1', to: ['me'], at: '2026-12-01T00:00:00Z' }),
    n({ id: '2', to: '*', at: '2026-12-03T00:00:00Z' }),
    n({ id: '3', to: ['other'], at: '2026-12-04T00:00:00Z' }),
    /* 내가 만든 알림은 나한테 안 온다 */
    n({ id: '4', to: '*', by: 'me', at: '2026-12-05T00:00:00Z' }),
  ]

  it('나한테 온 것만 최근 순으로', () => {
    expect(notifsFor(rows, 'me').map((x) => x.id)).toEqual(['2', '1'])
  })

  it('읽은 시각보다 뒤에 온 것이 안 읽은 것', () => {
    expect(unreadCount(rows, 'me', '')).toBe(2)
    expect(unreadCount(rows, 'me', '2026-12-02T00:00:00Z')).toBe(1)
    expect(unreadCount(rows, 'me', '2026-12-09T00:00:00Z')).toBe(0)
  })

  it('90일이 지난 줄은 치운다', () => {
    const now = Date.parse('2026-12-09T00:00:00Z')
    expect(staleNotifs([n({ id: 'old', at: '2026-01-01T00:00:00Z' }), n({ id: 'new' })], now))
      .toEqual(['old'])
  })

  it('시각은 짧게 적는다', () => {
    expect(shortTime(new Date(Date.now() - 5 * 60000).toISOString())).toBe('5분 전')
    expect(shortTime('')).toBe('')
  })
})

describe('결재가 움직일 때 누구에게 알리나', () => {
  const ctx = { me: '최대표', allUids: ['u1', 'u2', 'u3'], accountingUids: ['u2'] }
  const d = (steps: Doc['steps'], o: Partial<Doc> = {}): Doc =>
    ({ id: 'd1', type: 'expense', title: '11월 지출', drafter: 'u1', steps, ...o }) as Doc

  it('올리면 다음 차례에게, 나머지에게는 기안 소식', () => {
    const out = docNotifs(
      d([{ uid: 'u1', state: 'pending' }, { uid: 'u2', state: 'pending' }]),
      'submit',
      ctx,
    )
    expect(out[0]).toEqual({ to: ['u1'], text: '결재 차례입니다 — 「11월 지출」' })
    expect(out[1]).toEqual({ to: ['u3'], text: '최대표 님이 「11월 지출」을(를) 기안했습니다' })
  })

  it('중간 승인은 다음 사람과 기안자에게', () => {
    const out = docNotifs(
      d([{ uid: 'u1', state: 'approved' }, { uid: 'u2', state: 'pending' }]),
      'approve',
      ctx,
    )
    expect(out.map((x) => x.to)).toEqual([['u2'], ['u1']])
  })

  it('최종 승인된 지출결의서는 회계가 지급을 기다린다', () => {
    const out = docNotifs(d([{ uid: 'u1', state: 'approved' }]), 'approve', ctx)
    expect(out[0].text).toBe('「11월 지출」이(가) 최종 승인되었습니다')
    expect(out[1]).toEqual({ to: ['u2'], text: '「11월 지출」 지급 처리를 기다립니다' })
  })

  it('공문은 승인돼도 지급을 기다리지 않는다', () => {
    const out = docNotifs(
      d([{ uid: 'u1', state: 'approved' }], { type: 'official', subject: '대관 요청' }),
      'approve',
      ctx,
    )
    expect(out).toHaveLength(1)
    expect(out[0].text).toContain('「대관 요청」')
  })

  it('반려는 기안자에게만', () => {
    const out = docNotifs(d([{ uid: 'u1', state: 'rejected' }]), 'reject', ctx)
    expect(out).toEqual([
      { to: ['u1'], text: '최대표 님이 「11월 지출」을(를) 반려했습니다' },
    ])
  })

  it('결재 중 수정은 이미 도장을 찍은 사람에게 간다', () => {
    const out = docNotifs(
      d([{ uid: 'u1', state: 'approved' }, { uid: 'u2', state: 'pending' }]),
      'edit',
      ctx,
    )
    expect(out).toEqual([
      { to: ['u1'], text: '최대표 님이 「11월 지출」을(를) 고쳤습니다' },
    ])
    /* 아무도 안 찍었으면 알릴 사람이 없다 */
    expect(docNotifs(d([{ uid: 'u1', state: 'pending' }]), 'edit', ctx)).toEqual([])
  })
})

describe('shortTime 의 날짜', () => {
  /* UTC 로 끊으면 한국에서 새벽 0~9시에 온 알림이 하루 전으로 보인다. */
  it('이레가 넘으면 이 컴퓨터 시간으로 날짜를 적는다', () => {
    const at = new Date(2026, 11, 14, 1, 30)
    const old = new Date(at.getTime() - 40 * 24 * 3600 * 1000)
    expect(shortTime(old.toISOString())).toBe(
      `${old.getFullYear()}-${String(old.getMonth() + 1).padStart(2, '0')}-${String(
        old.getDate(),
      ).padStart(2, '0')}`,
    )
  })

  it('못 읽는 값은 빈 글자다', () => {
    expect(shortTime('뭐라고요')).toBe('')
    expect(shortTime(null)).toBe('')
  })
})
