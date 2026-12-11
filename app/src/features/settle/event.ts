/* ─── 행사 만들기와 지우기 ─── */

import { put, remove, newId } from '../../services/docs'
import { today } from '../format'
import type { LedgerRow, MbEvent } from '../../types/db'

/** 새 행사의 기본값. erp.html 의 newEvent 와 같은 값으로 시작한다 —
 *  여기서 달라지면 옛 행사와 새 행사의 계산 기준이 갈린다. */
export function blankEvent(uid: string): Omit<MbEvent, 'id'> {
  return {
    name: '새 행사',
    on: today(),
    place: '',
    mode: 'direct',
    net: 0,
    rev: 0,
    opex: 0,
    tax: 0,
    rate: 150_000,
    ratio: 50,
    cap: 300_000,
    unit: 10_000,
    members: [],
    status: 'draft',
    createdBy: uid,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

export async function createEvent(uid: string): Promise<string> {
  const id = newId('ev')
  await put('events', id, blankEvent(uid))
  return id
}

/** 장부에 이 행사로 오간 돈이 몇 건인가. */
export function ledgerTies(evId: string, ledger: Iterable<LedgerRow>): number {
  let n = 0
  for (const r of ledger) if (r?.ev === evId) n++
  return n
}

/* 장부에 이 행사로 오간 돈이 있으면 지울 수 없다.
   행사만 지우면 그 줄들은 통장 잔액에는 남은 채 행사별 수지에서만
   사라진다. 돈은 통장에서 움직였는데 어디에 쓴 돈인지 알 수 없게 된다. */
export function canDeleteEvent(
  ev: MbEvent,
  ledger: Iterable<LedgerRow>,
): string | null {
  if (ev.status !== 'draft') return '작성중인 행사만 지울 수 있습니다'
  const tied = ledgerTies(ev.id, ledger)
  if (tied) {
    return `장부에 이 행사로 오간 돈이 ${tied}건 있어 지울 수 없습니다. 회계 → 장부에서 먼저 정리해 주세요`
  }
  return null
}

export async function deleteEvent(
  ev: MbEvent,
  ledger: Iterable<LedgerRow>,
  approvalIds: string[],
): Promise<void> {
  const bad = canDeleteEvent(ev, ledger)
  if (bad) throw new Error(bad)
  /* 결재 기록을 남겨 두면 다음에 같은 id 가 생겼을 때 남의 승인이
     따라붙는다. 같이 지운다. */
  if (import.meta.env.VITE_DEMO === '1' || typeof window === 'undefined' || !('erpClient' in window)) {
    for (const aid of approvalIds) await remove('approvals', aid)
  }
  await remove('events', ev.id)
}
