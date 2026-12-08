/* ━━━ 정산도 결재다 ━━━
   지출결의서 같은 문서에는 알림이 붙어 있었는데 행사 정산에는 없었다.
   상신을 해 놓고도 아무한테도 안 가서, 올린 사람은 올렸다고 생각하고
   받을 사람은 모르는 채로 며칠이 흘렀다. 문서와 같은 길로 보낸다.

   옛 erp.html 의 settleSay/settleRows 를 옮겼다. 여기는 셈만 한다. */

import { compute } from '../settle/compute'
import { won } from '../format'
import { appLink, ymdKo, type Say, type SlackConf, type SlackKind } from './conf'
import type { MbEvent } from '../../types/db'

export function settleRows(ev: MbEvent): [string, unknown][] {
  const c = compute(ev)
  return [
    ['행사', ev.name || '—'],
    ['일자', ymdKo(ev.on)],
    ['인원', (ev.members ?? []).length + '명'],
    ['지급 총액', won(c.payTotal)],
  ]
}

/** 한 사람에게 보낼 한 통. 메일 주소가 없으면 채널로 간다 —
 *  조용히 사라지는 것보다 낫다. */
export function settleSay(
  ev: MbEvent,
  sub: string,
  cta: string,
  mail: string,
  sl: SlackConf,
  here: string,
): Say {
  return {
    what: (ev.name || '행사') + ' 정산',
    sub,
    rows: settleRows(ev),
    link: appLink(sl, here, 'settle/' + ev.id),
    cta: cta || '정산표 보기',
    to: mail,
  }
}

export interface PaidNums {
  /** 사례비 총액 (세전) */
  gross: number
  /** 이 정산에 붙는 원천세 */
  tax: number
  /** 실제로 통장에서 나간 돈 */
  net: number
  /** 떼고 보냈는가. 마블 기준은 전액 지급이라 보통 false. */
  withheld: boolean
  bankName: string
}

/** 지급 완료 한 통. 돈 이야기라 두 번째 채널이 있으면 그쪽으로 간다. */
export function paidSay(
  ev: MbEvent,
  on: string,
  n: PaidNums,
  sl: SlackConf,
  here: string,
): { kind: SlackKind; say: Say } {
  return {
    kind: 'settled',
    say: {
      what: ev.name || '행사',
      sub: ymdKo(on) + ' 이체 완료 · ' + (ev.members ?? []).length + '명',
      rows: [
        ['사례비 총액', won(n.gross)],
        /* 떼지 않았으면 「0원 뗐다」가 아니라 「회사가 부담해 익월 신고」라고
           적는다. 받는 사람이 자기 통장 금액과 맞춰 볼 수 있어야 한다. */
        n.withheld
          ? ['원천세 공제', '−' + won(n.tax)]
          : ['원천세 (회사 부담)', won(n.tax) + ' · 익월 신고'],
        ['실제 이체', won(n.net)],
        ['통장', n.bankName || '—'],
      ],
      link: appLink(sl, here, 'settle/' + ev.id),
      cta: '정산표 보기',
    },
  }
}
