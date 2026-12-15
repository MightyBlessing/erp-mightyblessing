import { describe, it, expect } from 'vitest'
import { newDocBody, newOfficialBody, newExpenseBody, OFFICIAL_FORMS } from './new'
import { missingFields } from './validate'
import type { Doc, Step } from './doc'

describe('새 문서의 속', () => {
  it('공문은 서식의 인사말과 아래 표를 들고 태어난다', () => {
    const b = newOfficialBody('rent', 'u1', { tel1: '02-000-0000' })
    expect(b.paras).toEqual(OFFICIAL_FORMS.rent.p)
    expect((b.ov as { k: string }[]).map((r) => r.k)).toContain('행사명')
    expect(b.tel1).toBe('02-000-0000')
    /* 수신·제목은 사람이 적는 자리다. 미리 채워 두면 지우고 쓴다. */
    expect(b.to).toBe('')
  })

  it('연락처는 설정에서 따라온다 — 코드에 안 박는다', () => {
    const b = newOfficialBody('rent', 'u1')
    expect(b.addr).toBe('')
    expect(b.tel1).toBe('')
  })

  it('올리는 사람이 1차 결재자다', () => {
    const b = newOfficialBody('rent', 'u1')
    expect(b.steps).toEqual([{ uid: 'u1', state: 'pending', at: '', memo: '' }])
    expect(newOfficialBody('rent', '').steps).toEqual([])
  })

  it('지출결의서에는 회계가 협조로 붙는다', () => {
    const b = newExpenseBody('u1', 'acc')
    expect(b.steps as Step[]).toHaveLength(2)
    expect((b.steps as Step[])[1]).toMatchObject({ uid: 'acc', role: 'coop' })
    /* 내가 회계면 나 혼자다 */
    expect(newExpenseBody('acc', 'acc').steps as Step[]).toHaveLength(1)
  })

  it('신청서는 서식의 칸을 빈 칸으로 깔아준다', () => {
    const b = newDocBody('purchase', { uid: 'u1', title: '구매품의서' })
    expect(b.item).toBe('')
    expect(b.amount).toBe('')
    expect(b.type).toBe('purchase')
  })

  it('출장신청서는 날짜 두 칸이 오늘로 채워진다', () => {
    const b = newDocBody('trip', { uid: 'u1', title: '출장신청서' })
    expect(String(b.from)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(b.to).toBe(b.from)
  })

  /* 만들기만 누르고 버린 문서가 번호를 먹으면 대장에 구멍이 남는다. */
  it('문서번호는 태어날 때 안 붙는다 — 최종 결재가 끝나야 붙는다', () => {
    expect(newOfficialBody('rent', 'u1').no).toBe('')
    expect(newExpenseBody('u1').no).toBe('')
    expect(newDocBody('trip', { uid: 'u1', title: '출장신청서' }).no).toBe('')
  })
})

describe('올리기 전 빈 칸 검사', () => {
  const d = (o: Partial<Doc>) => ({ id: 'd1', type: 'official', ...o }) as Doc

  it('공문은 수신과 제목이 있어야 한다', () => {
    expect(missingFields(d({}))).toEqual(['수신', '제목'])
    expect(missingFields(d({ to: '○○교회', subject: '대관 요청' }))).toEqual([])
  })

  it('지출결의서는 금액과 받는 사람이 있어야 한다', () => {
    expect(missingFields(d({ type: 'expense' }))).toEqual(['내역', '받는 사람'])
    expect(
      missingFields(
        d({ type: 'expense', payee: '○○문구', items: [{ qty: 2, price: 1000 }] }),
      ),
    ).toEqual([])
  })

  it('신청서는 서식이 꼭 채우라고 한 칸만 본다', () => {
    /* purchase 의 r 칸은 item · amount · why */
    expect(missingFields(d({ type: 'purchase' }))).toEqual([
      '구매 품목',
      '예상 금액',
      '필요한 이유',
    ])
    expect(
      missingFields(d({ type: 'purchase', item: '마이크', amount: 50000, why: '필요' })),
    ).toEqual([])
  })
})
