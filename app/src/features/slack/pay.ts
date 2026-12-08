/* ─── 지급 알림 ───
   「언제 나갈 예정인가」와 「나갔다」를 슬랙에 한 줄씩 보낸다.
   받을 사람이 ERP 를 열어보지 않아도 되게 하려는 것이라, 금액과
   받는 사람을 글 안에 적는다.

   erp.html 의 setSched / payExpense 안에 있던 글을 그대로 옮겼다. */

import { docStatus, type Doc } from '../docs/doc'
import { expTotal } from '../docs/preview'
import { won } from '../format'
import { appLink, ymdKo, type Say, type SlackConf } from './conf'
import { docLabel } from './doc'

export function dueSay(
  d: Doc,
  on: string,
  sl: SlackConf,
  here: string,
): Say {
  return {
    what: docLabel(d),
    sub: ymdKo(on) + '에 나갈 예정입니다',
    rows: [
      ['금액', won(expTotal(d))],
      ['받는 사람', String(d.payee ?? '') || '—'],
      ['예정일', on],
    ],
    link: appLink(sl, here, 'docs/d/' + d.id),
    cta: '문서 보기',
  }
}

export function paidSay(
  d: Doc,
  o: { on: string; by: string; bank: string; keepSched: string },
  sl: SlackConf,
  here: string,
): Say {
  const rows: [string, unknown][] = [
    ['금액', won(expTotal(d))],
    ['받는 사람', String(d.payee ?? '') || '—'],
    ['통장', o.bank || '—'],
  ]
  /* 예정과 실제가 다르면 그 차이를 적는다. 매번 적으면 잡음이고,
     안 적으면 밀린 줄을 아무도 모른다. */
  if (o.keepSched && o.keepSched !== o.on) {
    rows.push(['예정 대비', '예정 ' + o.keepSched + ' → 실제 ' + o.on])
  }
  return {
    what: docLabel(d),
    sub: ymdKo(o.on) + ' 이체 완료 · 처리 ' + o.by,
    rows,
    link: appLink(sl, here, 'docs/d/' + d.id),
    cta: '문서 보기',
  }
}

/** 지급 처리를 할 수 있는 사람인가. 회계 역할과 관리자다 —
 *  승인과 달리, 실제로 통장을 열어 송금한 사람만 누를 수 있어야 한다. */
export function canPayNow(d: Doc, isAccounting: boolean, isAdmin: boolean): boolean {
  if (docStatus(d) !== 'approved') return false
  return isAccounting || isAdmin
}
