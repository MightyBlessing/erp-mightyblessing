import { serverPayment } from '../../services/payment'
import { put, patch, newId } from '../../services/docs'
import { compute } from './compute'
import { INC_RATE, LOC_RATE } from './compute'
import { won } from '../format'
import { fullItem } from './items'
import type { MbEvent, LedgerRow } from '../../types/db'
import type { ApprovalKind } from './progress'

function nowISO() {
  return new Date().toISOString()
}

/** 결재 기록 한 줄. id 를 `행사__종류__사람` 으로 두면
 *  같은 사람이 두 번 눌러도 줄이 늘지 않는다. */
export function approvalId(evId: string, kind: ApprovalKind, uid: string) {
  return `${evId}__${kind}__${uid}`
}

export async function logApproval(
  evId: string,
  kind: ApprovalKind,
  uid: string,
  note = '',
  round?: string,
) {
  await put('approvals', approvalId(evId, kind, uid), {
    eventId: evId,
    uid,
    kind,
    round,
    note,
    at: nowISO(),
  })
}

/* ── 의견 ──
   결재에 올라간 정산은 올린 사람과 회계만 고친다. 그러면 자기
   금액이 이상해 보이는 팀원은 할 말이 없어진다 — 확인을 누르거나
   누르지 않거나 둘뿐이고, 누르지 않으면 까닭도 안 남는다.

   그래서 의견을 남긴다. 결재 조건을 세는 데는 쓰지 않는다. 기록에
   남고 올린 사람과 회계에게 알림이 갈 뿐이다. 고치는 것은 여전히
   고칠 수 있는 사람의 일이다.

   id 를 새로 뽑아 한 사람이 여러 번 남길 수 있게 둔다. 결재 기록의
   다른 줄들과 달리 의견은 덮어쓸 것이 아니다 — 나중 말이 앞의 말을
   지우면 오간 이야기가 사라진다.

   시각만으로는 모자란다. Date.now() 는 밀리초라, 빠르게 두 번
   누르거나 단추가 두 번 먹으면 같은 id 가 나와 앞의 말이 지워진다. */
export async function addNote(evId: string, uid: string, note: string) {
  const text = note.trim()
  if (!text) throw new Error('의견을 적어주세요')
  await put('approvals', `${evId}__note__${uid}__${newId('n')}`, {
    eventId: evId,
    uid,
    kind: 'note',
    note: text,
    at: nowISO(),
  })
}

/** 사람 한 명에게 붙는 원천세. 소득세와 지방소득세를 따로 내림한다. */
export function taxOf(amount: number) {
  return {
    inc: Math.floor(amount * INC_RATE),
    loc: Math.floor(amount * LOC_RATE),
  }
}

/** 이 정산에 붙는 원천세 총액. 총액에 한 번 걸지 않고 사람마다 건다 —
 *  지급명세서가 사람마다 내림해서 계산하므로, 총액에 걸면 1원 단위에서
 *  신고 서류와 어긋난다. */
export function whTotalOf(ev: MbEvent): number {
  return compute(ev).whTotal
}

/** 장부에서 이 행사로 들어간 줄을 찾는다. 없으면 null. */
export function ledIdBySrc(
  ledger: Map<string, LedgerRow>,
  src: string,
): string | null {
  for (const [k, v] of ledger) if (v?.src === src) return k
  return null
}

/** 장부에 한 줄 적는다. 이미 그 행사 줄이 있으면 덮어쓴다 —
 *  같은 지급이 두 줄로 들어가면 잔액이 두 배로 틀어진다. */
export async function postLedger(
  ledger: Map<string, LedgerRow>,
  src: string,
  body: Omit<LedgerRow, 'id' | 'src'>,
) {
  const old = ledIdBySrc(ledger, src)
  const id = old ?? newId('l')
  await put('ledger', id, { ...body, src })
}

/* ── 단추들 ── */

/* ── 예산을 넘어도 막지 않는다 (2026-12-10, 현빈님 결정) ──
   여기 c.over 를 보고 막는 가드가 있었다. 그런데 over 는 축소를 거친
   뒤 값을 비교해서 구조상 참이 될 수 없다 — 한 번도 막은 적이 없다.
   막는 쪽으로 살릴 수도 있었지만, 「넘으면 모두 같은 비율로 줄인다」가
   이미 정해 둔 규칙이라 막는 건 그 규칙과 어긋난다. 문제는 넘었다는
   걸 모르고 지나가는 쪽이었고, 그건 올리기 직전에 확인을 받는 것으로
   잡는다 (ApprovalPanel). */
export async function submitSettle(ev: MbEvent, uid = '') {
  /* 올린 것도 결재 기록이다. 옛 앱은 남겼는데 여기서는 상태만
     바꾸고 있었다 — 그래서 기록이 회계 승인부터 시작했고, 누가
     언제 올렸는지는 어디에도 없었다. 돌려보냈다가 다시 올리면
     id 가 같아 줄이 늘지 않고 시각만 새로 적힌다. */
  await patch<MbEvent>('events', ev.id, {
    status: 'submitted',
    updatedAt: nowISO(),
  } as Partial<MbEvent>)
  // AWS는 상태 변경과 상신 기록을 같은 트랜잭션에서 저장한다.
  if (uid && (typeof window === 'undefined' || import.meta.env.VITE_DEMO === '1'))
    await logApproval(ev.id, 'submit', uid)
}

/** 돌려보낸다. 작성중으로 되돌리되 결재 기록은 지우지 않는다 —
 *  누가 언제 돌려보냈는지가 남아야 한다. */
export async function rejectSettle(ev: MbEvent, uid: string, note = '') {
  await logApproval(ev.id, 'reject', uid, note, ev.approvalRound)
  if (typeof window !== 'undefined' && 'erpClient' in window && import.meta.env.VITE_DEMO !== '1') return
  await patch<MbEvent>('events', ev.id, {
    status: 'draft',
    updatedAt: nowISO(),
  } as Partial<MbEvent>)
}

/** 지급 완료. 통장을 고르면 장부에도 같이 적는다.
 *  안 고르면 장부에는 안 들어간다 — 그 경우 정산 화면에
 *  「장부에 안 들어갔습니다」 알림이 남는다. */
export async function markPaid(
  ev: MbEvent,
  opts: {
    on: string
    bank: string
    /** 떼고 보냈는가. 마블 기준은 전액 지급이라 보통 false. */
    withheld: boolean
    uid: string
    ledger: Map<string, LedgerRow>
  },
) {
  const payment = serverPayment('events', ev.id, {on:opts.on,bank:opts.bank,withheld:opts.withheld})
  if (payment) { await payment; return }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.on)) {
    throw new Error('이체일을 넣어주세요')
  }
  const c = compute(ev)
  const gross = c.payTotal
  const txTot = whTotalOf(ev)
  const net = opts.withheld ? gross - txTot : gross

  await patch<MbEvent>('events', ev.id, {
    status: 'paid',
    paidOn: opts.on,
    payBank: opts.bank,
    updatedAt: nowISO(),
  } as Partial<MbEvent>)

  /* 종류는 'paid' 다. 'ceo' 로 찍으면 지급을 누른 회계가
     대표 결재를 한 것으로 세어진다 — 아무도 모르게 결재 한 줄이 빈다. */
  await logApproval(ev.id, 'paid', opts.uid, '지급 완료')

  if (!opts.bank) return

  await postLedger(opts.ledger, `ev:${ev.id}`, {
    on: opts.on,
    dir: 'out',
    amt: net,
    bank: opts.bank,
    ev: ev.id,
    biz: '다. 예배운영',
    /* 코드를 붙여야 총괄에서 그 행사 묶음 밑으로 들어간다. 그냥
       '사례비'로 두면 행사마다 따로 선 「사례비」가 쌓인다.
       (2026-12-13 회의 — 세부 항목별로 손익을 본다) */
    item: fullItem(ev.code ?? '', '사례비'),
    party: `${(ev.members ?? []).length}명`,
    memo: `${ev.name || '행사'} 사례비`,
    way: '계좌이체',
    note: opts.withheld
      ? `세전 ${won(gross)} · 원천세 ${won(txTot)} 공제`
      : `전액 지급 · 원천세 ${won(txTot)}은 회사 부담`,
  })
}

/** 통장을 안 고르고 지급해서 장부에 빠진 정산을 나중에 넣는다.
 *
 *  지급일이 비어 있는 지난 정산이 있다 (마피스피스·에버랜드, 2026-12-14).
 *  지급이 끝난 정산은 고칠 수 없으니 지급일을 채울 길이 없어서, 여기서
 *  이체일을 같이 받는다. 받은 날은 행사에도 적어 둔다 — 안 그러면
 *  장부에는 날이 있는데 행사에는 없는 채로 갈린다. */
export async function fixLedger(
  ev: MbEvent,
  opts: { bank: string; ledger: Map<string, LedgerRow>; on?: string },
) {
  if (ev.status !== 'paid') throw new Error('지급 완료된 정산만 넣을 수 있습니다')
  if (ledIdBySrc(opts.ledger, `ev:${ev.id}`)) {
    throw new Error('이미 장부에 들어가 있습니다')
  }
  if (!opts.bank) throw new Error('나간 통장을 골라주세요')

  const c = compute(ev)
  const had = String(ev.paidOn ?? '').slice(0, 10)
  const on = /^\d{4}-\d{2}-\d{2}$/.test(had)
    ? had
    : String(opts.on ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) throw new Error('이체일을 넣어주세요')
  if (on !== had) {
    await patch<MbEvent>('events', ev.id, {
      paidOn: on,
      updatedAt: nowISO(),
    } as Partial<MbEvent>)
  }

  await postLedger(opts.ledger, `ev:${ev.id}`, {
    on,
    dir: 'out',
    amt: c.payTotal,
    bank: opts.bank,
    ev: ev.id,
    biz: '다. 예배운영',
    /* 코드를 붙여야 총괄에서 그 행사 묶음 밑으로 들어간다. 그냥
       '사례비'로 두면 행사마다 따로 선 「사례비」가 쌓인다.
       (2026-12-13 회의 — 세부 항목별로 손익을 본다) */
    item: fullItem(ev.code ?? '', '사례비'),
    party: `${(ev.members ?? []).length}명`,
    memo: `${ev.name || '행사'} 사례비`,
    way: '계좌이체',
    note: `전액 지급 · 원천세 ${won(whTotalOf(ev))}은 회사 부담 · 지급 후에 넣음`,
  })
}
