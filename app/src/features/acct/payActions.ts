import { serverPayment } from '../../services/payment'
/* 지급 처리가 바꾸는 것들. 화면에서 떼어 놓아야 「무엇이 저장되는가」를
   테스트로 묶어둘 수 있다 — 돈이 나간 기록이라 되돌릴 수 없다. */

import { patch } from '../../services/docs'
import { postLedger } from '../settle/actions'
import { docStatus, type Doc } from '../docs/doc'
import { expTotal, METHODS } from '../docs/preview'
import { payOf, payState, paidPatch, type Pay } from './pay'
import type { LedgerRow } from '../../types/db'

function nowISO() {
  return new Date().toISOString()
}

const YMD = /^\d{4}-\d{2}-\d{2}$/

/** 지급 예정일을 잡거나(on) 지운다(''). */
export async function setSched(d: Doc, on: string, uid: string) {
  if (on && !YMD.test(on)) throw new Error('날짜를 넣어주세요')
  const pay: Pay = { ...payOf(d) }
  if (on) {
    pay.schedOn = on
    ;(pay as Record<string, unknown>).schedBy = uid
    ;(pay as Record<string, unknown>).schedAt = nowISO()
  } else {
    delete pay.schedOn
    delete (pay as Record<string, unknown>).schedBy
    delete (pay as Record<string, unknown>).schedAt
  }
  await patch<Doc>('docs', d.id, { pay, updatedAt: nowISO() } as Partial<Doc>)
}

export interface PayOpts {
  on: string
  memo: string
  /** banks 의 id. 비면 장부에 안 넣는다. */
  bank: string
  uid: string
  ledger: Map<string, LedgerRow>
  /** 장부에 적을 행사 이름. 없으면 운영비로 들어간다. */
  evName?: string
}

/** 지급 완료. 한 번 기록하면 되돌릴 수 없다.
 *  통장을 고르면 장부에도 한 줄 들어간다 — 안 고르면 안 들어가고,
 *  그 사실을 화면에서 말해준다. */
export async function payExpense(d: Doc, o: PayOpts): Promise<{ ledger: boolean }> {
  const payment = serverPayment('docs', d.id, {on:o.on,bank:o.bank,memo:o.memo})
  if (payment) return payment
  if (docStatus(d) !== 'approved') {
    throw new Error('승인이 끝난 문서만 지급 처리할 수 있습니다')
  }
  if (payState(d) === 'paid') throw new Error('이미 지급 처리된 건입니다')
  if (!YMD.test(o.on)) throw new Error('이체일을 넣어주세요')

  await patch<Doc>('docs', d.id, {
    pay: paidPatch(d, o.on, o.uid, o.memo),
    updatedAt: nowISO(),
  } as Partial<Doc>)

  if (!o.bank) return { ledger: false }

  await postLedger(o.ledger, 'doc:' + d.id, {
    on: o.on,
    dir: 'out',
    amt: expTotal(d),
    bank: o.bank,
    ev: String(d.eventId ?? ''),
    /* 행사에 매단 지출은 예배운영으로, 아니면 운영비로 들어간다.
       장부에서 사업을 비워두면 「미분류」로 모여 합계가 안 맞는다. */
    biz: d.eventId ? '다. 예배운영' : '가. 운영비',
    item: String(d.account ?? d.title ?? '').slice(0, 40),
    party: String(d.payee ?? '').slice(0, 40),
    memo:
      String(d.subject ?? d.title ?? '문서') + (o.evName ? ' · ' + o.evName : ''),
    way: METHODS[String(d.method ?? '')] ?? '',
    note: o.memo,
  })
  return { ledger: true }
}
