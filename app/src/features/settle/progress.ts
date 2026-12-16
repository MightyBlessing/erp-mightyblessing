/* ─── 정산 결재가 어디까지 왔나 ───
   erp.html 의 progress()/payeeCount()/evTurn() 을 옮긴 것이다.
   누가 승인해야 돈이 나가는지를 정하는 자리라, 계산과 마찬가지로
   화면에서 떼어내고 테스트를 붙였다. */

import { compute, num, type CalcEvent, type CalcMember } from './compute'

/* ─── 회계는 언제나 전원이다 (2026-12-10, 현빈님) ───
   12월 8일에 「지급 대상이 3명 이하면 회계 한 명만」 이라는 지름길을
   넣었었다. 정해진 결재 순서는 그게 아니다 —

       결재 올리기 → 회계 2명 검토 → 팀원 확인 → 대표 최종결재

   작은 건이라고 눈 하나를 빼면, 눈이 둘일 때만 걸리는 실수는
   작은 건에서 영영 안 걸린다. 금액이 작다는 게 틀려도 된다는
   뜻은 아니다. 지름길은 없앴다. */

/* submit 과 note 는 결재 조건을 세는 데 쓰이지 않는다 — 기록에만
   남는다. 누가 언제 올렸는지가 없으면 기록이 회계 승인부터 시작하고,
   의견은 세는 것이 아니라 오간 이야기다. */
export type ApprovalKind =
  | 'submit'
  | 'note'
  | 'accounting'
  | 'ceo'
  | 'confirm'
  | 'paid'
  | 'reject'
export type Role = 'accounting' | 'ceo' | 'member'

export interface ApprovalRec {
  round?: string
  eventId: string
  kind: ApprovalKind
  uid: string
  at?: string
}

export interface ProgressInput {
  /** uid → 역할 */
  roles: Record<string, Role>
  /** 이 행사에 달린 결재 기록들 */
  approvals: ApprovalRec[]
  /** 정산표에 이름이 올라 있고 ERP 계정이 연결된 사람들의 uid */
  confirmUids: string[]
  /** 이름은 올라 있는데 계정이 없어서 못 누르는 사람 수.
   *  confirmListOf 가 세어 준다. 안 주면 옛 방식대로 빼서 센다. */
  noAcct?: number
  /** 계정이 없는 사람들의 이름 */
  noAcctNames?: string[]
  /** 회계·대표라서 확인 대상에서 뺀 사람 수 */
  skipped?: number
}

export interface ProgressOut {
  acc: string[]
  ceo: string[]
  okAcc: string[]
  need: string[]
  okConf: string[]
  missConf: string[]
  /** 명부에만 있고 계정이 없어서 누를 방법이 없는 사람 수 */
  noAcct: number
  /** 회계·대표라서 확인 대상에서 뺀 사람 수 */
  skipped: number
  /** 계정이 없어서 못 누르는 사람들의 이름 */
  noAcctNames: string[]
  confirmNeed: number
  confirmDone: boolean
  payees: number
  accNeed: number
  accDone: boolean
  ceoDone: boolean
  status: string
}

/** 명단에 올라 있어도 0원이면 지급 대상이 아니다. */
export function payeeCount(ev: CalcEvent): number {
  const c = compute(ev)
  let n = 0
  ;(ev.members ?? []).forEach((_m: CalcMember, i: number) => {
    /* 등급별 단가로 계산해 둔 일급을 쓴다. 예외적 지원만 나온 사람도
       받는 돈이 있으면 지급 대상이다. */
    if (num(c.dayPay[i]) + num(c.alloc[i]) > 0) n++
  })
  return n
}

export function progress(
  ev: CalcEvent & { approvalRound?: string; id?: string; status?: string; members?: CalcMember[] },
  { roles, approvals, confirmUids, noAcct: noAcctIn, noAcctNames, skipped }: ProgressInput,
): ProgressOut {
  const list = approvals.filter(a => !ev.approvalRound || a.round === ev.approvalRound).sort((a, b) =>
    (a.at ?? '') < (b.at ?? '') ? -1 : 1,
  )
  /* ── 이번 회차의 도장만 센다 (2026-12-15) ──
     돌려보내도 결재 기록은 지우지 않는다 — 누가 언제 돌려보냈는지가
     남아야 한다. 그런데 세는 쪽까지 지난 회차를 같이 세고 있었다.
     그래서 다시 올리는 순간 회계 승인이 이미 끝난 것으로 잡혔고,
     회계가 바뀐 숫자를 보기도 전에 팀원 확인이 열렸다. 회의에서 정한
     「회계가 승인하지 않은 지출은 장부에 안 넣는다」가 여기서 뚫린다.

     마지막 「결재 올리기」 시각을 회차의 시작으로 본다. 그 전 도장은
     기록에 그대로 남지만 세지 않는다 — 지운 게 아니라 안 세는 것이다.

     올린 기록이 아예 없는 옛 정산은 가를 선이 없으니 전부 센다.
     없는 기록을 근거로 이미 받은 승인을 무르면 그게 더 틀리다. */
  const subs = list.filter((a) => a.kind === 'submit')
  const since = subs.length ? (subs[subs.length - 1].at ?? '') : ''
  const round = since ? list.filter((a) => (a.at ?? '') >= since) : list

  const acc = Object.keys(roles).filter((u) => roles[u] === 'accounting')
  const ceo = Object.keys(roles).filter((u) => roles[u] === 'ceo')

  const okAcc = acc.filter((u) =>
    round.some((a) => a.kind === 'accounting' && a.uid === u),
  )
  const okCeo = round.filter((a) => a.kind === 'ceo')
  const confirms = round.filter((a) => a.kind === 'confirm')

  const need = confirmUids
  const cu = confirms.map((a) => a.uid)
  const okConf = need.filter((u) => cu.includes(u))
  const missConf = need.filter((u) => !cu.includes(u))
  /* 세어서 받은 값이 있으면 그걸 쓴다. 빼서 세면 회계·대표처럼
     「일부러 뺀 사람」까지 계정 없는 사람으로 둔갑한다. */
  const noAcct =
    noAcctIn === undefined
      ? (ev.members ?? []).length - need.length
      : noAcctIn

  /* 과반이면 넘어간다 (2026-12-08). 전원을 기다리게 했더니 한 사람이
     답을 안 해도 정산 전체가 멈췄다. 다만 「열어주는 것」과 「없던 일로
     하는 것」은 다르다 — 확인 안 한 사람은 과반을 넘겼든 아니든
     이름이 결재 기록에 남는다. */
  const confirmNeed = need.length ? Math.floor(need.length / 2) + 1 : 0
  const confirmDone = okConf.length >= confirmNeed

  const payees = payeeCount(ev)
  const accNeed = acc.length
  const accDone = acc.length > 0 && okAcc.length >= accNeed
  const ceoDone = okCeo.length > 0

  const derived =
    ev.status === 'paid'
      ? 'paid'
      : ev.status === 'submitted' && accDone && ceoDone
        ? 'approved'
        : (ev.status ?? 'draft')

  return {
    acc,
    ceo,
    okAcc,
    need,
    okConf,
    missConf,
    noAcct: noAcct < 0 ? 0 : noAcct,
    skipped: skipped ?? 0,
    noAcctNames: noAcctNames ?? [],
    confirmNeed,
    confirmDone,
    payees,
    accNeed,
    accDone,
    ceoDone,
    status: derived,
  }
}

/** 지금 이 정산이 누구 손에 있는가. 알림과 독촉이 이 답을 보고 간다. */
export function evTurn(
  ev: CalcEvent & { id?: string; status?: string },
  input: ProgressInput,
): string[] | null {
  const p = progress(ev, input)

  /* ─── 승인된 뒤에도 차례는 남아 있다 ───
     예전에는 대표 결재가 끝나는 순간 정산이 「차례 없음」이 됐다.
     그런데 돈은 아직 안 나갔다. 알림도 독촉도 멈추고, 회계가
     ERP 를 직접 켜보기 전까지 아무도 모르는 채로 며칠이 갔다.
     지급 대기는 회계 차례다. */
  if (p.status === 'approved') return p.acc

  if (p.status !== 'submitted') return null

  if (!p.accDone) {
    const w = p.acc.filter((u) => !p.okAcc.includes(u))
    if (w.length) return w
  }
  /* 회계가 끝나면 다음은 대표가 아니라 아직 자기 금액을 보지 않은
     팀원이다. 「알림 다시 보내기」가 그 사람들에게 가야 맞다. */
  if (!p.confirmDone) return p.missConf.slice()
  if (!p.ceoDone && p.ceo.length) return p.ceo.slice(0, 1)
  return null
}
