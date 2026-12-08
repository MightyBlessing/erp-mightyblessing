import { describe, expect, it } from 'vitest'
import { docRows, docSay, lineText, waitingUids } from './doc'
import type { Doc, Step } from '../docs/doc'

const NAMES: Record<string, string> = { u1: '최대표', u2: '김준철', u3: '이팀원' }
const MAILS: Record<string, string> = { u1: 'a@mb.com', u2: 'b@mb.com', u3: 'c@mb.com' }
const ctx = {
  nameOf: (u: string) => NAMES[u] ?? '알 수 없음',
  mailOf: (u: string) => MAILS[u] ?? '',
  me: '김준철',
  here: 'https://erp.example.com/',
}
const SL = { hook: 'https://hooks.slack.com/x' }

const step = (uid: string, state: Step['state'] = 'pending'): Step => ({ uid, state })

function doc(over: Partial<Doc> = {}): Doc {
  return {
    id: 'd1',
    type: 'official',
    title: '공연 협조 요청',
    date: '2026-12-05',
    drafter: 'u3',
    steps: [step('u2'), step('u1')],
    ...over,
  }
}

describe('결재선 한 줄', () => {
  it('찍은 사람에게 표시를 붙인다', () => {
    const d = doc({ steps: [step('u2', 'approved'), step('u1')] })
    expect(lineText(d, ctx.nameOf)).toBe('김준철 ✓ → 최대표')
  })

  it('반려는 다른 표시다', () => {
    const d = doc({ steps: [step('u2', 'rejected')] })
    expect(lineText(d, ctx.nameOf)).toBe('김준철 ✗')
  })
})

describe('지금 차례', () => {
  it('아직 안 찍은 사람 중 맨 앞', () => {
    expect(waitingUids(doc({ steps: [step('u2', 'approved'), step('u1')] }))).toEqual(['u1'])
  })

  it('다 찍었으면 비어 있다', () => {
    expect(waitingUids(doc({ steps: [step('u2', 'approved'), step('u1', 'approved')] }))).toEqual([])
  })
})

describe('문서 종류마다 다른 줄', () => {
  it('공문은 수신을 적는다', () => {
    const r = docRows(doc({ to: '명성교회' }), ctx.nameOf)
    expect(r).toContainEqual(['수신', '명성교회'])
  })

  it('수신이 비어 있으면 줄표', () => {
    expect(docRows(doc(), ctx.nameOf)).toContainEqual(['수신', '—'])
  })

  it('지출결의서는 금액과 받는 사람을 적는다', () => {
    const d = doc({ type: 'expense', payee: '박조명', items: [{ amt: 500_000 }] })
    const r = docRows(d, ctx.nameOf)
    expect(String(r.find((x) => x[0] === '금액')?.[1])).toContain('받는 사람 박조명')
  })

  it('품의서는 예상 금액을 적는다', () => {
    const r = docRows(doc({ type: 'purchase', amount: 860_000 }), ctx.nameOf)
    expect(r).toContainEqual(['예상 금액', '860,000원'])
  })

  it('금액이 0이면 그 줄을 안 넣는다', () => {
    /* 「예상 금액 0원」은 적은 적이 없다는 뜻이지 공짜라는 뜻이 아니다. */
    const r = docRows(doc({ type: 'purchase' }), ctx.nameOf)
    expect(r.some((x) => x[0] === '예상 금액')).toBe(false)
  })

  it('어느 종류든 결재선은 들어간다', () => {
    for (const t of ['official', 'expense', 'purchase', 'trip']) {
      expect(docRows(doc({ type: t }), ctx.nameOf).some((x) => x[0] === '결재선')).toBe(true)
    }
  })
})

describe('무엇을 누구에게', () => {
  it('상신하면 지금 차례인 사람에게 결재 요청', () => {
    const out = docSay(doc(), 'submit', ctx, SL)!
    expect(out.kind).toBe('ask')
    expect(out.say.to).toBe('b@mb.com')
    expect(out.say.cta).toBe('결재하러 가기')
  })

  it('중간 승인이면 다음 사람에게 결재 요청', () => {
    /* 이 한 줄이 없으면 앞사람이 승인한 걸 뒷사람이 모른다. */
    const d = doc({ steps: [step('u2', 'approved'), step('u1')] })
    const out = docSay(d, 'approve', ctx, SL)!
    expect(out.kind).toBe('ask')
    expect(out.say.to).toBe('a@mb.com')
    expect(out.say.sub).toContain('김준철 님이 승인했습니다')
  })

  it('마지막 승인이면 기안자에게 최종 승인', () => {
    const d = doc({ steps: [step('u2', 'approved'), step('u1', 'approved')] })
    const out = docSay(d, 'approve', ctx, SL)!
    expect(out.kind).toBe('ok')
    expect(out.say.to).toBe('c@mb.com')
  })

  it('지출결의서가 최종 승인되면 지급이 남았다고 덧붙인다', () => {
    const d = doc({ type: 'expense', steps: [step('u2', 'approved')] })
    expect(docSay(d, 'approve', ctx, SL)!.say.foot).toBe('지급 처리를 기다립니다.')
  })

  it('공문은 그 말을 안 붙인다 — 나갈 돈이 없다', () => {
    const d = doc({ steps: [step('u2', 'approved')] })
    expect(docSay(d, 'approve', ctx, SL)!.say.foot).toBe('')
  })

  it('반려는 기안자에게 가고 다시 쓰라고 한다', () => {
    const out = docSay(doc(), 'reject', ctx, SL)!
    expect(out.kind).toBe('no')
    expect(out.say.to).toBe('c@mb.com')
    expect(out.say.cta).toBe('다시 작성하기')
  })

  it('결재 중 수정은 채널로만 간다', () => {
    /* 이미 도장을 찍은 사람이 무엇에 찍었는지 달라진 것이라,
       한 사람이 아니라 본 사람 모두가 알아야 한다. */
    const out = docSay(doc(), 'edit', ctx, SL)!
    expect(out.kind).toBe('edit')
    expect(out.say.to).toBeUndefined()
  })

  it('링크는 그 문서 주소로 바로 간다', () => {
    const out = docSay(doc(), 'submit', ctx, SL)!
    expect(out.say.link).toBe('https://erp.example.com/docs/d/d1')
  })

  it('설정에 적어 둔 주소가 있으면 그쪽으로', () => {
    const out = docSay(doc(), 'submit', ctx, { ...SL, base: 'https://erp.mb.com' })!
    expect(out.say.link).toBe('https://erp.mb.com/docs/d/d1')
  })
})
