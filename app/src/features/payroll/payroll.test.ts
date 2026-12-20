/* 월급은 돈이 달마다 같은 사람에게 나가는 자리다. 한 번 두 장이 서면
   그 달에 두 번 이체되고, 아무도 그걸 종이에서 못 잡는다. 그래서
   「두 번 눌러도 한 장」과 「계좌 없는 사람이 보인다」를 묶어 둔다.

   실제 금액과 실명은 안 쓴다 — 저장소가 공개다. */

import { describe, it, expect } from 'vitest'
import {
  dropRow,
  isPayroll,
  newPayrollBody,
  payOnOf,
  payrollDocId,
  payrollDue,
  payrollLines,
  payrollSteps,
  payrollTodo,
  payrollTotal,
  setRow,
  thisYm,
  ymLabel,
  ymShift,
  type PayrollConf,
  type PayrollLine,
} from './payroll'
import type { Doc } from '../docs/doc'
import type { Person } from '../../types/db'

const P = (id: string, name: string, bank?: string, acct?: string): Person =>
  ({ id, name, ...(bank ? { bank } : {}), ...(acct ? { acct } : {}) }) as Person

const PEOPLE: Record<string, Person> = {
  p1: P('p1', '가가가', '가나은행', '1-2-3'),
  p2: P('p2', '나나나', '가나은행', '4-5-6'),
  p3: P('p3', '다다다'),
}

const CONF: PayrollConf = {
  rows: [
    { pid: 'p1', amt: 1000, since: '2026-10' },
    { pid: 'p2', amt: 800 },
    { pid: 'p3', amt: 800 },
  ],
}

const L = (o: Partial<PayrollLine>): PayrollLine => ({
  pid: 'p1',
  name: '가가가',
  amt: 1000,
  bank: '가나은행',
  acct: '1-2-3',
  noAcct: false,
  gone: false,
  ...o,
})

describe('달 다루기', () => {
  it('오늘이 속한 달을 YYYY-MM 으로 준다', () => {
    expect(thisYm(new Date(2026, 11, 20))).toBe('2026-12')
  })
  it('한 자리 달도 0 을 붙인다', () => {
    expect(thisYm(new Date(2027, 0, 5))).toBe('2027-01')
  })
  it('사람이 읽는 이름으로 바꾼다', () => {
    expect(ymLabel('2026-12')).toBe('2026년 12월')
  })
  it('12월 다음은 이듬해 1월이다', () => {
    expect(ymShift('2026-12', 1)).toBe('2027-01')
  })
  it('1월 앞은 지난해 12월이다', () => {
    expect(ymShift('2027-01', -1)).toBe('2026-12')
  })
})

describe('지급 예정일', () => {
  it('그 달의 지급일을 그대로 준다', () => {
    expect(payOnOf('2026-12')).toBe('2026-12-25')
  })
  it('지급일을 바꿔 둘 수 있다', () => {
    expect(payOnOf('2026-12', 10)).toBe('2026-12-10')
  })
  /* 25일이 성탄절이라 24일에 보냈다. 빨간날은 모르므로 당기지 않는다 —
     반쯤 맞는 자동은 틀렸을 때 아무도 안 본다. */
  it('빨간날이어도 앞당기지 않는다', () => {
    expect(payOnOf('2026-12', 25)).toBe('2026-12-25')
  })
  it('그 달에 없는 날짜는 말일로 당긴다', () => {
    expect(payOnOf('2027-02', 31)).toBe('2027-02-28')
  })
})

describe('한 사람의 한 달은 한 장이다', () => {
  it('문서 id 는 달과 사람으로만 정해진다', () => {
    expect(payrollDocId('2026-12', 'p1')).toBe(payrollDocId('2026-12', 'p1'))
  })
  it('달이 다르면 다른 문서다', () => {
    expect(payrollDocId('2026-12', 'p1')).not.toBe(payrollDocId('2027-01', 'p1'))
  })
  it('사람이 다르면 다른 문서다', () => {
    expect(payrollDocId('2026-12', 'p1')).not.toBe(payrollDocId('2026-12', 'p2'))
  })
})

describe('명단 읽기', () => {
  it('이름과 계좌는 명부에서 따라온다', () => {
    const [a] = payrollLines(CONF, PEOPLE, [], '2026-12')
    expect(a.name).toBe('가가가')
    expect(a.bank).toBe('가나은행')
    expect(a.noAcct).toBe(false)
  })
  it('계좌가 없으면 표가 선다', () => {
    const rows = payrollLines(CONF, PEOPLE, [], '2026-12')
    expect(rows.find((r) => r.pid === 'p3')?.noAcct).toBe(true)
  })
  it('명부에서 사라진 사람은 지우지 않고 보여준다', () => {
    const rows = payrollLines(CONF, {}, [], '2026-12')
    expect(rows).toHaveLength(3)
    expect(rows.every((r) => r.gone)).toBe(true)
  })
  it('명단에 적힌 순서를 지킨다', () => {
    const rows = payrollLines(CONF, PEOPLE, [], '2026-12')
    expect(rows.map((r) => r.pid)).toEqual(['p1', 'p2', 'p3'])
  })
  it('이미 만든 문서를 그 줄에 붙인다', () => {
    const d = { id: 'x', type: 'expense', form: 'payroll', ym: '2026-12', pid: 'p2' } as Doc
    const rows = payrollLines(CONF, PEOPLE, [d], '2026-12')
    expect(rows.find((r) => r.pid === 'p2')?.doc).toBe(d)
    expect(rows.find((r) => r.pid === 'p1')?.doc).toBeUndefined()
  })
  it('다른 달 문서는 안 붙인다', () => {
    const d = { id: 'x', type: 'expense', form: 'payroll', ym: '2026-11', pid: 'p1' } as Doc
    expect(payrollLines(CONF, PEOPLE, [d], '2026-12')[0].doc).toBeUndefined()
  })
  it('월급이 아닌 지출결의서는 안 붙인다', () => {
    const d = { id: 'x', type: 'expense', ym: '2026-12', pid: 'p1' } as Doc
    expect(payrollLines(CONF, PEOPLE, [d], '2026-12')[0].doc).toBeUndefined()
  })
  it('명단이 없으면 빈 목록이다', () => {
    expect(payrollLines(undefined, PEOPLE, [], '2026-12')).toEqual([])
  })
})

describe('이번 달에 나갈 것', () => {
  it('거른 사람은 뺀다', () => {
    const rows = [L({}), L({ pid: 'p2', off: true })]
    expect(payrollDue(rows).map((r) => r.pid)).toEqual(['p1'])
  })
  it('명부에서 사라진 사람은 뺀다 — 이체할 데가 없다', () => {
    expect(payrollDue([L({ gone: true })])).toEqual([])
  })
  it('금액이 0 이면 뺀다', () => {
    expect(payrollDue([L({ amt: 0 })])).toEqual([])
  })
  it('합계는 나갈 것만 센다', () => {
    expect(payrollTotal([L({}), L({ pid: 'p2', amt: 800, off: true })])).toBe(1000)
  })
  it('이미 문서가 선 사람은 또 만들지 않는다', () => {
    const rows = [L({}), L({ pid: 'p2', doc: { id: 'x', type: 'expense' } as Doc })]
    expect(payrollTodo(rows).map((r) => r.pid)).toEqual(['p1'])
  })
})

describe('결재선은 대표까지 간다', () => {
  it('올린 사람 · 회계 · 대표 순이다', () => {
    const s = payrollSteps('u1', 'acc', 'ceo') ?? []
    expect(s.map((x) => x.uid)).toEqual(['u1', 'acc', 'ceo'])
  })
  it('회계는 협조로 선다', () => {
    const s = payrollSteps('u1', 'acc', 'ceo') ?? []
    expect(s[1].role).toBe('coop')
  })
  /* 대표 도장이 빠지면 명단을 고친 사람이 곧 월급을 정한 사람이 된다. */
  it('내가 회계여도 대표는 따로 선다', () => {
    const s = payrollSteps('acc', 'acc', 'ceo') ?? []
    expect(s.map((x) => x.uid)).toEqual(['acc', 'ceo'])
  })
  it('내가 대표면 두 번 서지 않는다', () => {
    const s = payrollSteps('ceo', 'acc', 'ceo') ?? []
    expect(s.map((x) => x.uid)).toEqual(['ceo', 'acc'])
  })
  it('대표가 없으면 거기서 끝난다', () => {
    const s = payrollSteps('u1', 'acc') ?? []
    expect(s.map((x) => x.uid)).toEqual(['u1', 'acc'])
  })
})

describe('월급 문서의 속', () => {
  const body = newPayrollBody(L({}), {
    ym: '2026-12',
    payOn: '2026-12-24',
    uid: 'u1',
    accountingUid: 'acc',
    ceoUid: 'ceo',
  })

  it('지출결의서와 같은 종류다 — 지급과 장부가 쓰던 길을 쓴다', () => {
    expect(body.type).toBe('expense')
  })
  it('월급이라는 표가 달린다', () => {
    expect(isPayroll(body as Doc)).toBe(true)
  })
  it('귀속월과 사람을 들고 있다', () => {
    expect(body.ym).toBe('2026-12')
    expect(body.pid).toBe('p1')
  })
  it('금액은 내역 한 줄로 들어간다', () => {
    expect(body.items).toEqual([{ name: '2026년 12월 급여', qty: 1, price: 1000, note: '' }])
  })
  it('받는 사람과 계좌가 명부에서 채워진다', () => {
    expect(body.payee).toBe('가가가')
    expect(body.payeeAcct).toBe('1-2-3')
  })
  /* 사례비로 꽂히면 원천세 신고에 섞인다. 월급은 인건비다. */
  it('계정과목은 인건비다', () => {
    expect(body.account).toBe('인건비')
  })
  it('지급 예정일이 들어간다', () => {
    expect(body.dueDate).toBe('2026-12-24')
  })
  it('제목만 봐도 누구의 어느 달인지 안다', () => {
    expect(body.title).toBe('급여 2026년 12월 · 가가가')
  })
  it('작성중으로 선다 — 결재는 사람이 올린다', () => {
    expect(body.status).toBe('draft')
  })

  it('보통 지출결의서는 월급이 아니다', () => {
    expect(isPayroll({ id: 'x', type: 'expense' } as Doc)).toBe(false)
  })
})

describe('명단 고치기', () => {
  it('없던 사람은 뒤에 붙인다', () => {
    const c = setRow(CONF, { pid: 'p9', amt: 500 })
    expect(c.rows?.map((r) => r.pid)).toEqual(['p1', 'p2', 'p3', 'p9'])
  })
  it('있던 사람은 자리를 지키며 고쳐진다', () => {
    const c = setRow(CONF, { pid: 'p2', amt: 900 })
    expect(c.rows?.map((r) => r.pid)).toEqual(['p1', 'p2', 'p3'])
    expect(c.rows?.[1].amt).toBe(900)
  })
  /* 금액만 고칠 때 전업 선언한 달이 날아가면, 언제부터 받았는지를
     나중에 아무도 못 찾는다. */
  it('금액만 고쳐도 전업 선언한 달은 남는다', () => {
    expect(setRow(CONF, { pid: 'p1', amt: 1200 }).rows?.[0].since).toBe('2026-10')
  })
  it('빼면 그 사람만 빠진다', () => {
    expect(dropRow(CONF, 'p2').rows?.map((r) => r.pid)).toEqual(['p1', 'p3'])
  })
  it('명단이 없어도 넣을 수 있다', () => {
    expect(setRow(undefined, { pid: 'p1', amt: 100 }).rows).toHaveLength(1)
  })
})
