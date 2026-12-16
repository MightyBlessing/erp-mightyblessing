/* ─── 받은 수입 ───
   「받기로 한 돈」(ev.rev)과 「실제로 들어온 돈」은 다르다. 둘을 하나로
   합쳐 두면 미수금이 안 보이고, 안 들어온 돈으로 사례비를 잡게 된다.

   통장을 고르면 장부에도 같이 들어간다. 안 넣으면 통장 잔액과 행사
   수입이 따로 놀아서, 나중에 어느 쪽이 맞는지 아무도 모른다.
   지울 때도 장부 줄을 같이 지운다 — 안 그러면 안 들어온 돈이
   통장에 남는다. (erp.html 의 addRcv / delRcv) */

import { sb } from '../../services/client'
import { isDemo } from '../../services/demo'
import { patch, remove, newId } from '../../services/docs'
import { ledIdBySrc, postLedger } from './actions'
import { fullItem } from './items'
import type { LedgerRow, MbEvent, Rcv } from '../../types/db'

/** 이 수입 줄이 만든 장부 줄의 이름표. 같은 이름표면 같은 줄이다. */
export function rcvSrc(evId: string, rid: string): string {
  return `rev:${evId}:${rid}`
}

export interface RcvDraft {
  on: string
  amt: number
  bank?: string
  memo?: string
}

/** 넣기 전에 막을 것. 날짜와 금액이 없으면 장부가 거짓말을 한다. */
export function checkRcv(d: RcvDraft): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.on ?? '').slice(0, 10))) {
    return '받은 날짜를 넣어주세요'
  }
  if (!(Number(d.amt) > 0)) return '받은 금액을 넣어주세요'
  return null
}

export async function addRcv(
  ev: MbEvent,
  d: RcvDraft,
  uid: string,
  ledger: Map<string, LedgerRow>,
): Promise<void> {
  const bad = checkRcv(d)
  if (bad) throw new Error(bad)

  const row: Rcv = {
    id: newId('r'),
    on: String(d.on).slice(0, 10),
    amt: Number(d.amt),
    bank: d.bank ?? '',
    memo: (d.memo ?? '').trim(),
    by: uid,
    at: new Date().toISOString(),
  }
  if (sb && !isDemo) return sb.receipt(ev.id,row.id,row)
  await patch<MbEvent>('events', ev.id, {
    rcvs: [...(ev.rcvs ?? []), row],
    updatedAt: new Date().toISOString(),
  })

  /* 통장을 안 고르면 장부에는 안 넣는다. 현금으로 받았거나 아직
     어느 통장인지 모를 때가 있다 — 그걸 억지로 넣으면 통장 잔액이
     틀린다. */
  if (!row.bank) return

  await postLedger(ledger, rcvSrc(ev.id, row.id), {
    on: row.on,
    dir: 'in',
    amt: row.amt,
    bank: row.bank,
    ev: ev.id,
    biz: '다. 예배운영',
    item: fullItem(ev.code ?? '', '행사 수입'),
    party: (ev.name ?? '').slice(0, 40),
    memo: (ev.name || '행사') + ' 수입' + (row.memo ? ' · ' + row.memo : ''),
    way: '계좌이체',
  })
}

export async function delRcv(
  ev: MbEvent,
  rid: string,
  ledger: Map<string, LedgerRow>,
): Promise<void> {
  if (sb && !isDemo) return sb.receipt(ev.id,rid)
  await patch<MbEvent>('events', ev.id, {
    rcvs: (ev.rcvs ?? []).filter((r) => r.id !== rid),
    updatedAt: new Date().toISOString(),
  })
  /* 장부 줄도 같이 지운다. 안 그러면 안 들어온 돈이 통장에 남는다. */
  const lid = ledIdBySrc(ledger, rcvSrc(ev.id, rid))
  if (lid) await remove('ledger', lid)
}
