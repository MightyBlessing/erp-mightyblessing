/* ─── 월급 한 번에 처리하기 ───

   월급은 사람 수만큼 문서가 선다. 한 장씩 열어 올리고 한 장씩 도장을
   찍으면 사람 수만큼 손이 간다. 횟수가 늘면 내용을 안 보고 누르게 된다.

   그래도 문서를 한 장으로 합치지는 않는다. 받는 계좌가 사람마다 다르고,
   지급 한 건이 장부 한 줄·통장 한 줄과 맞아야 검산이 선다. 합치는 것은
   누르는 횟수이지 돈이 나간 기록이 아니다.

   여기는 무엇을 저장하고 누구에게 알릴지만 정한다. 쓰는 것은 화면이 한다. */

import {
  canEditNow,
  currentStep,
  docStatus,
  isMyTurn,
  nextDocNo,
  type Doc,
  type Step,
} from '../docs/doc'
import { drafterFirst } from '../docs/line'
import { expTotal } from '../docs/preview'
import { missingFields } from '../docs/validate'
import { payState } from '../acct/pay'
import { docLabel, waitingUids } from '../slack/doc'
import { appLink, ymdKo, type Say, type SlackConf, type SlackKind } from '../slack/conf'
import { ymLabel, won } from '../format'

export interface PlanRow {
  id: string
  title: string
  /** 이대로 저장한다 */
  patch: Partial<Doc>
  /** 저장한 뒤의 문서. 알림은 이걸 보고 짓는다. */
  after: Doc
}

/** 못 하는 장과 그 까닭. 조용히 빼면 왜 덜 올라갔는지 아무도 모른다. */
export interface PlanStop {
  id: string
  title: string
  why: string
}

export interface Plan {
  go: PlanRow[]
  stop: PlanStop[]
}

function stampAt(steps: Step[], i: number, at: string, memo: string): Step[] {
  return steps.map((s, k) => (k === i ? { ...s, state: 'approved', at, memo } : s))
}

/** 작성중인 것을 한 번에 올린다.
 *
 *  올리는 사람이 결재선 맨 위(기안)면 그 도장도 같이 찍는다. 안 그러면
 *  올리고 나서 자기 차례를 한 번 더 눌러야 한다. 다만 결재선에 자기밖에
 *  없으면 찍지 않는다 — 올리는 순간 최종 승인이 되어 버린다.
 *
 *  한 장이 막혀도 나머지는 올린다. */
export function planSubmit(
  docs: Doc[],
  o: { uid: string; isAdmin: boolean; now: string },
): Plan {
  const go: PlanRow[] = []
  const stop: PlanStop[] = []
  for (const d of docs) {
    if (docStatus(d) !== 'draft') continue
    const title = docLabel(d)
    const block = (why: string) => stop.push({ id: d.id, title, why })
    if (!canEditNow(d, o.uid, o.isAdmin)) {
      block('기안자만 올릴 수 있습니다')
      continue
    }
    const miss = missingFields(d)
    if (!String(d.payeeBank ?? '').trim() || !String(d.payeeAcct ?? '').trim()) {
      miss.push('받는 계좌')
    }
    if (miss.length) {
      block('빈 칸: ' + miss.join(' · '))
      continue
    }
    let steps = drafterFirst(d.steps ?? [], String(d.drafter ?? ''))
    if (!steps.length) {
      block('결재선이 없습니다')
      continue
    }
    if (steps.length > 1 && steps[0].uid === o.uid && steps[0].state === 'pending') {
      steps = stampAt(steps, 0, o.now, '')
    }
    const patch: Partial<Doc> = { status: 'submitted', steps, updatedAt: o.now }
    go.push({ id: d.id, title, patch, after: { ...d, ...patch } })
  }
  return { go, stop }
}

/** 내 차례인 것에 한 번에 도장을 찍는다.
 *
 *  마지막 도장이면 번호를 매긴다. 방금 매긴 번호도 이미 나간 번호로 쳐야
 *  같은 번호가 두 장에 안 붙는다.
 *
 *  반려는 없다. 반려 사유는 장마다 달라서 문서를 열고 적는다. */
export function planApprove(
  docs: Doc[],
  o: { uid: string; now: string; memo?: string; all: Doc[] },
): Plan {
  const go: PlanRow[] = []
  const seen = [...o.all]
  for (const d of docs) {
    if (!isMyTurn(d, o.uid)) continue
    const steps = stampAt(d.steps ?? [], currentStep(d), o.now, o.memo ?? '')
    const patch: Partial<Doc> = { steps, updatedAt: o.now }
    if (!d.no && docStatus({ ...d, steps }) === 'approved') {
      patch.no = nextDocNo(seen, String(d.type ?? ''))
    }
    const after: Doc = { ...d, ...patch }
    seen.push(after)
    go.push({ id: d.id, title: docLabel(d), patch, after })
  }
  return { go, stop: [] }
}

/** 결재가 끝났고 아직 안 나간 것. 예정일만 잡힌 것도 안 나간 것이다. */
export function payable(docs: Doc[]): Doc[] {
  return docs.filter((d) => docStatus(d) === 'approved' && payState(d) !== 'paid')
}

export function sumOf(docs: Doc[]): number {
  return docs.reduce((a, d) => a + expTotal(d), 0)
}

/* ── 알림 ──
   세 장을 한 번에 처리하고 알림이 세 통 가면 받는 쪽은 그대로 세 번이다.
   다음에 움직일 사람마다 한 통으로 묶는다. */

export interface BatchTell {
  kind: SlackKind
  say: Say
  /** 앱 안 알림을 받을 사람 */
  to: string[]
  text: string
}

export interface TellCtx {
  ym: string
  me: string
  nameOf: (uid: string) => string
  mailOf: (uid: string) => string
  accountingUids: string[]
  here: string
}

function rowsOf(docs: Doc[]): [string, unknown][] {
  return [
    ['대상', docs.map((d) => String(d.payee ?? '')).join(', ')],
    ['합계', won(sumOf(docs))],
  ]
}

function linkOf(c: TellCtx, sl: SlackConf): string {
  return appLink(sl, c.here, 'acct/payroll?ym=' + c.ym)
}

/** 올렸거나 승인한 뒤. */
export function moveTells(
  afters: Doc[],
  verb: '올렸습니다' | '승인했습니다',
  c: TellCtx,
  sl: SlackConf,
): BatchTell[] {
  const waiting = new Map<string, Doc[]>()
  const done = new Map<string, Doc[]>()
  for (const d of afters) {
    const next = waitingUids(d)[0]
    const [m, k] = next ? [waiting, next] : [done, String(d.drafter ?? '')]
    m.set(k, [...(m.get(k) ?? []), d])
  }
  const out: BatchTell[] = []
  for (const [next, docs] of waiting) {
    const what = `${ymLabel(c.ym)} 급여 ${docs.length}장`
    out.push({
      kind: 'ask',
      say: {
        what,
        sub: `${c.me} 님이 ${verb}`,
        rows: rowsOf(docs),
        link: linkOf(c, sl),
        cta: '한 번에 결재하러 가기',
        to: c.mailOf(next),
      },
      to: [next],
      text: `결재 차례입니다 — ${what}`,
    })
  }
  for (const [drafter, docs] of done) {
    const what = `${ymLabel(c.ym)} 급여 ${docs.length}장`
    out.push({
      kind: 'ok',
      say: {
        what,
        sub: `기안 ${c.nameOf(drafter)} · 마지막 승인 ${c.me}`,
        rows: rowsOf(docs),
        link: linkOf(c, sl),
        foot: '지급 처리를 기다립니다.',
        to: c.mailOf(drafter),
      },
      to: [...new Set([drafter, ...c.accountingUids])].filter(Boolean),
      text: `${what}이 최종 승인되었습니다. 지급 처리를 기다립니다`,
    })
  }
  return out
}

/** 지급한 뒤. */
export function paidTell(
  docs: Doc[],
  o: { on: string; bank: string },
  c: TellCtx,
  sl: SlackConf,
): BatchTell {
  const what = `${ymLabel(c.ym)} 급여 ${docs.length}건`
  return {
    kind: 'paid',
    say: {
      what,
      sub: `${ymdKo(o.on)} 이체 완료 · 처리 ${c.me}`,
      rows: [...rowsOf(docs), ['통장', o.bank || '—']],
      link: linkOf(c, sl),
      cta: '급여 보기',
    },
    to: [...new Set(docs.map((d) => String(d.drafter ?? '')))].filter(Boolean),
    text: `${what} ${won(sumOf(docs))} 지급이 끝났습니다`,
  }
}
