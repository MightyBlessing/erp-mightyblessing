/* 한 번 눌러 여러 장을 움직이는 자리다. 한 장이 잘못되면 여러 장이 같이
   잘못되므로, 무엇이 저장되는지를 묶어 둔다.
   실제 금액과 실명은 안 쓴다 — 저장소가 공개다. */

import { describe, it, expect } from 'vitest'
import { moveTells, paidTell, payable, planApprove, planSubmit, sumOf, type TellCtx } from './batch'
import { newPayrollBody, type PayrollLine } from './payroll'
import { docStatus, nextDocNo, type Doc } from '../docs/doc'

const NOW = '2026-12-22T00:00:00.000Z'

function mk(pid: string, name: string, over: Partial<Doc> = {}): Doc {
  const line = { pid, name, amt: 1000, bank: '가나은행', acct: '1-2-3', noAcct: false, gone: false }
  const body = newPayrollBody(line as PayrollLine, {
    ym: '2026-12',
    payOn: '2026-12-24',
    uid: 'acc',
    accountingUid: 'acc',
    ceoUid: 'ceo',
  })
  return { ...body, id: 'pay-2026-12-' + pid, ...over } as Doc
}

const three = () => [mk('p1', '가가가'), mk('p2', '나나나'), mk('p3', '다다다')]
const submitted = () =>
  planSubmit(three(), { uid: 'acc', isAdmin: false, now: NOW }).go.map((r) => r.after)
const approved = () => planApprove(submitted(), { uid: 'ceo', now: NOW, all: [] }).go.map((r) => r.after)

const ctx: TellCtx = {
  ym: '2026-12',
  me: '김회계',
  nameOf: (u) => u,
  mailOf: (u) => u + '@example.com',
  accountingUids: ['acc', 'acc2'],
  here: 'https://erp.example/',
}

describe('한 번에 올리기', () => {
  it('기안자가 올리면 기안 도장까지 찍혀 바로 대표 차례가 된다', () => {
    const p = planSubmit(three(), { uid: 'acc', isAdmin: false, now: NOW })
    expect(p.go).toHaveLength(3)
    for (const r of p.go) {
      expect(r.patch.status).toBe('submitted')
      expect(r.patch.steps?.map((s) => s.state)).toEqual(['approved', 'pending'])
      expect(docStatus(r.after)).toBe('progress')
    }
  })

  it('관리자가 남의 것을 올리면 기안자 도장은 대신 찍지 않는다', () => {
    const p = planSubmit(three(), { uid: 'adm', isAdmin: true, now: NOW })
    expect(p.go).toHaveLength(3)
    expect(p.go[0].patch.steps?.[0].state).toBe('pending')
  })

  it('기안자도 관리자도 아니면 못 올린다', () => {
    const p = planSubmit(three(), { uid: 'x', isAdmin: false, now: NOW })
    expect(p.go).toHaveLength(0)
    expect(p.stop).toHaveLength(3)
  })

  it('결재선에 자기뿐이면 도장을 안 찍는다 — 올리자마자 승인되면 안 된다', () => {
    const d = mk('p1', '가가가')
    const p = planSubmit([{ ...d, steps: [d.steps![0]] }], { uid: 'acc', isAdmin: false, now: NOW })
    expect(docStatus(p.go[0].after)).toBe('submitted')
  })

  it('계좌 없는 한 장만 빼고 까닭을 말한다', () => {
    const p = planSubmit([mk('p1', '가가가'), mk('p2', '나나나', { payeeAcct: '' })], {
      uid: 'acc',
      isAdmin: false,
      now: NOW,
    })
    expect(p.go.map((r) => r.id)).toEqual(['pay-2026-12-p1'])
    expect(p.stop[0].why).toContain('받는 계좌')
  })

  it('이미 올라간 것은 다시 건드리지 않는다', () => {
    const p = planSubmit(submitted(), { uid: 'acc', isAdmin: false, now: NOW })
    expect(p).toEqual({ go: [], stop: [] })
  })
})

describe('한 번에 승인하기', () => {
  it('번호가 겹치지 않고 이미 나간 번호 다음부터 이어진다', () => {
    const old = mk('old', '라라라', { no: nextDocNo([], 'expense') })
    const p = planApprove(submitted(), { uid: 'ceo', now: NOW, all: [old] })
    const nos = p.go.map((r) => String(r.patch.no))
    expect(new Set([...nos, old.no]).size).toBe(4)
    expect(nos[0]).toBe(nextDocNo([old], 'expense'))
    expect(p.go.every((r) => docStatus(r.after) === 'approved')).toBe(true)
  })

  it('내 차례가 아니면 아무것도 안 한다', () => {
    expect(planApprove(submitted(), { uid: 'acc', now: NOW, all: [] }).go).toHaveLength(0)
    expect(planApprove(three(), { uid: 'acc', now: NOW, all: [] }).go).toHaveLength(0)
  })

  it('마지막 도장이 아니면 번호를 안 매긴다', () => {
    const docs = planSubmit(three(), { uid: 'adm', isAdmin: true, now: NOW }).go.map((r) => r.after)
    const p = planApprove(docs, { uid: 'acc', now: NOW, all: [] })
    expect(p.go).toHaveLength(3)
    expect(p.go.every((r) => !('no' in r.patch))).toBe(true)
  })

  it('앞사람 도장과 원본은 그대로 둔다', () => {
    const docs = submitted()
    const before = JSON.stringify(docs)
    const p = planApprove(docs, { uid: 'ceo', now: 'later', all: [] })
    expect(p.go[0].patch.steps?.[0].at).toBe(NOW)
    expect(JSON.stringify(docs)).toBe(before)
  })
})

describe('한 번에 지급하기', () => {
  it('승인이 끝났고 안 나간 것만 고른다', () => {
    const [a, b, c] = approved()
    const paid = { ...b, pay: { state: 'paid' } } as Doc
    const sched = { ...c, pay: { state: 'pending', schedOn: '2026-12-24' } } as Doc
    expect(payable([a, paid, sched, ...submitted()]).map((d) => d.id)).toEqual([a.id, c.id])
  })

  it('합계는 문서에 적힌 금액으로 낸다', () => {
    expect(sumOf(three())).toBe(3000)
  })
})

describe('알림은 묶어서 한 통', () => {
  it('세 장을 올려도 다음 차례에게 한 통만 간다', () => {
    const t = moveTells(submitted(), '올렸습니다', ctx, {})
    expect(t).toHaveLength(1)
    expect(t[0].to).toEqual(['ceo'])
    expect(t[0].say.to).toBe('ceo@example.com')
    expect(t[0].say.link).toBe('https://erp.example/acct/payroll?ym=2026-12')
  })

  it('최종 승인은 기안자와 회계에게 겹치지 않게 간다', () => {
    const t = moveTells(approved(), '승인했습니다', ctx, {})
    expect(t).toHaveLength(1)
    expect(t[0].kind).toBe('ok')
    expect(t[0].to).toEqual(['acc', 'acc2'])
  })

  it('지급도 한 통이다', () => {
    const t = paidTell(approved(), { on: '2026-12-24', bank: '주거래' }, ctx, {})
    expect(t.kind).toBe('paid')
    expect(t.text).toContain('3건')
  })
})
