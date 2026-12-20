/* ─── 월급 ───
   2026-12-14 #op-finance 공지로 전업자 월급이 시작됐다. 12월 25일이
   빨간날이라 24일에 세 사람에게 보냈고, 그 송금은 ERP 밖에서 손으로
   나갔다 — 결재도 장부도 안 거쳤다.

   월급은 행사 사례비와 다르다. 행사는 그때그때 사람도 금액도 바뀌지만
   월급은 같은 사람에게 같은 금액이 달마다 나간다. 그래서 정산표가 아니라
   명단을 둔다. 명단은 설정(config/payroll)에 있고, 달마다 「만들기」를
   한 번 누르면 명단에 있는 사람 수만큼 문서가 선다.

   ── 왜 지출결의서와 같은 종류인가 ──
   월급 문서를 새 종류로 만들면 결재·지급·장부·증빙·슬랙이 저마다
   「지출결의서일 때만」으로 적혀 있는 자리를 전부 새로 쳐야 한다. 열네
   군데다. 하나만 빠뜨려도 결재는 끝났는데 지급 단추가 안 보이는 문서가
   생긴다 — 돈이 걸린 자리에서 조용히 막히는 게 제일 나쁘다.

   월급은 실제로 지출결의서가 맞다. 결재받아 돈이 나가고 장부에 꽂힌다.
   그래서 종류는 그대로 두고 form 에 표를 달아 둔다. 그 표 하나로 화면이
   「급여」라 부르고, 돈이 지나가는 길은 쓰던 길을 그대로 쓴다.

   ── 두 번 눌러도 한 장인 이유 ──
   문서 id 를 ym 과 사람으로 짜 둔다. 나연님 지출결의서가 슬랙에서 세
   장 생겼던 것이 id 가 매번 새로 났기 때문이다. 월급은 「한 사람의 한
   달」이 하나뿐이므로, id 를 그걸로 만들면 두 번 눌러도 한 장이다.

   금액과 이름은 여기 없다. 저장소가 공개라서 설정에만 둔다. */

import { PAYROLL_FORM, type Doc } from '../docs/doc'
import { ymLabel } from '../format'
import type { Person } from '../../types/db'

/** 명단 한 줄. 사람과 월액만 있고 이름·계좌는 명부에서 따라온다 —
 *  여기 이름을 베껴 두면 명부에서 고쳐도 월급은 옛 이름으로 나간다. */
export interface PayrollRow {
  /** people 의 id */
  pid: string
  /** 월액 */
  amt: number
  /** 전업 선언한 달 (YYYY-MM). 규칙이 아니라 기록이다 —
   *  언제부터 받기 시작했는지를 나중에 아무도 못 찾는 일이 없게. */
  since?: string
  /** 이번 달은 거른다. 명단에서 지우면 언제부터였는지가 같이 사라진다. */
  off?: boolean
}

export interface PayrollConf {
  /** 매달 지급일. 기본 25일. */
  day?: number
  rows?: PayrollRow[]
}

export const PAY_DAY_DEF = 25

/** 장부에 적히는 계정과목. 행사 사례비와 섞이면 원천세 신고가 틀어진다. */
export const PAYROLL_ACCOUNT = '인건비'

export { PAYROLL_FORM }

export function isPayroll(d: Doc | null | undefined): boolean {
  return Boolean(d && d.form === PAYROLL_FORM)
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 오늘이 속한 달 'YYYY-MM' */
export function thisYm(now = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`
}

/* 달 이름 짓기는 월급만의 일이 아니라 날짜 다루기다. 종이도 그 이름을
   쓰므로 format 에 둔다 — 여기 두면 종이가 월급 쪽을 거꾸로 불러온다. */
export { ymLabel }

/** 한 달 앞뒤로 옮긴다. 12월에서 다음은 이듬해 1월이다. */
export function ymShift(ym: string, by: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym ?? ''))
  if (!m) return ym
  const t = Number(m[1]) * 12 + (Number(m[2]) - 1) + by
  return `${Math.floor(t / 12)}-${pad2((t % 12) + 1)}`
}

/** 지급 예정일. 그 달의 day 일을 그대로 준다.
 *
 *  주말이나 빨간날이라고 앞당기지 않는다. 주말만 당기면 성탄절·설날은
 *  그냥 지나가는데, 화면은 「알아서 당겨 준다」처럼 보인다. 반쯤 맞는
 *  자동은 틀렸을 때 아무도 안 본다. 기본값만 넣고 고치게 둔다. */
export function payOnOf(ym: string, day = PAY_DAY_DEF): string {
  const m = /^(\d{4})-(\d{2})$/.exec(String(ym ?? ''))
  if (!m) return ''
  const y = Number(m[1])
  const mo = Number(m[2])
  /* 그 달에 없는 날짜는 말일로 당긴다 — 2월 31일은 3월 3일이 된다. */
  const last = new Date(y, mo, 0).getDate()
  const d = Math.min(Math.max(1, Math.floor(day) || PAY_DAY_DEF), last)
  return `${m[1]}-${m[2]}-${pad2(d)}`
}

/** 한 사람의 한 달은 문서 하나다. */
export function payrollDocId(ym: string, pid: string): string {
  return `pay-${ym}-${pid}`
}

export interface PayrollLine {
  pid: string
  name: string
  amt: number
  bank: string
  acct: string
  /** 이체할 데가 없다. 명부에 계좌를 안 넣은 사람이다. */
  noAcct: boolean
  /** 명단에는 있는데 명부에서 사라진 사람. 지우면 안 되고 보여줘야 한다. */
  gone: boolean
  since?: string
  off?: boolean
  /** 이 달에 이미 선 문서. 없으면 아직 안 만든 것이다. */
  doc?: Doc
}

/** 명단에 이름·계좌와 이미 만든 문서를 붙여 한 줄씩.
 *  순서는 명단에 적힌 순서 그대로다 — 이름순으로 다시 세우면
 *  대표가 적어 둔 순서가 매번 흐트러진다. */
export function payrollLines(
  conf: PayrollConf | undefined,
  people: Record<string, Person>,
  docs: Doc[],
  ym: string,
): PayrollLine[] {
  const made = new Map<string, Doc>()
  for (const d of docs) {
    if (isPayroll(d) && String(d.ym ?? '') === ym) made.set(String(d.pid ?? ''), d)
  }
  return (conf?.rows ?? []).map((r) => {
    const p = people[r.pid]
    const bank = String(p?.bank ?? '').trim()
    const acct = String(p?.acct ?? '').trim()
    return {
      pid: r.pid,
      name: String(p?.name ?? '').trim(),
      amt: Number(r.amt) || 0,
      bank,
      acct,
      noAcct: !bank || !acct,
      gone: !p,
      since: r.since,
      off: r.off,
      doc: made.get(r.pid),
    }
  })
}

/** 이번 달에 실제로 나갈 줄. 거른 사람과 명부에서 사라진 사람은 뺀다. */
export function payrollDue(lines: PayrollLine[]): PayrollLine[] {
  return lines.filter((l) => !l.off && !l.gone && l.amt > 0)
}

/** 아직 문서가 안 선 줄. 「만들기」가 세울 것들이다. */
export function payrollTodo(lines: PayrollLine[]): PayrollLine[] {
  return payrollDue(lines).filter((l) => !l.doc)
}

export function payrollTotal(lines: PayrollLine[]): number {
  return payrollDue(lines).reduce((a, l) => a + l.amt, 0)
}

/** 월급 결재선 — 올린 사람 → 회계 → 대표.
 *
 *  지출결의서는 회계까지만 기본으로 세운다. 월급은 대표가 마지막에
 *  봐야 한다. 누구에게 얼마가 나가는지를 정하는 사람이 대표이고,
 *  그 도장이 없으면 명단을 고친 사람이 곧 월급을 정한 사람이 된다.
 *
 *  같은 사람이 두 자리를 겸하면 한 번만 세운다. */
export function payrollSteps(
  uid: string,
  accountingUid?: string,
  ceoUid?: string,
): Doc['steps'] {
  const out: NonNullable<Doc['steps']> = []
  const add = (u: string | undefined, role?: string) => {
    const v = String(u ?? '').trim()
    if (!v || out.some((s) => s.uid === v)) return
    out.push({ uid: v, ...(role ? { role } : {}), state: 'pending', at: '', memo: '' })
  }
  add(uid)
  add(accountingUid, 'coop')
  add(ceoUid)
  return out
}

export interface NewPayrollOpts {
  ym: string
  payOn: string
  uid: string
  accountingUid?: string
  ceoUid?: string
}

/** 월급 문서 한 장의 속.
 *
 *  지출결의서와 같은 칸을 쓴다 — items 로 금액이 나오고, payee·계좌로
 *  이체하고, account 로 장부에 꽂힌다. 그래야 지급 화면과 장부가
 *  고쳐질 일 없이 그대로 돈다. */
export function newPayrollBody(line: PayrollLine, o: NewPayrollOpts): Omit<Doc, 'id'> {
  const label = ymLabel(o.ym)
  const now = new Date().toISOString()
  return {
    type: 'expense',
    form: PAYROLL_FORM,
    ym: o.ym,
    pid: line.pid,
    title: `급여 ${label} · ${line.name}`,
    no: '',
    date: o.payOn.slice(0, 10) || '',
    eventId: '',
    account: PAYROLL_ACCOUNT,
    method: 'bank',
    payee: line.name,
    payeeBank: line.bank,
    payeeAcct: line.acct,
    dueDate: o.payOn,
    note: '',
    items: [{ name: `${label} 급여`, qty: 1, price: line.amt, note: '' }],
    pay: { state: 'pending', at: '', by: '', memo: '' },
    steps: payrollSteps(o.uid, o.accountingUid, o.ceoUid),
    status: 'draft' as const,
    drafter: o.uid,
    createdAt: now,
    updatedAt: now,
  }
}

/** 명단을 고친다. 같은 사람을 두 번 넣지 않는다. */
export function setRow(conf: PayrollConf | undefined, row: PayrollRow): PayrollConf {
  const rows = [...(conf?.rows ?? [])]
  const i = rows.findIndex((r) => r.pid === row.pid)
  if (i >= 0) rows[i] = { ...rows[i], ...row }
  else rows.push(row)
  return { ...(conf ?? {}), rows }
}

export function dropRow(conf: PayrollConf | undefined, pid: string): PayrollConf {
  return { ...(conf ?? {}), rows: (conf?.rows ?? []).filter((r) => r.pid !== pid) }
}
