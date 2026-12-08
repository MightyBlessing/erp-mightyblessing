/* ─── 결재가 움직일 때 슬랙에 한 줄 ───
   사람들이 하루 종일 보는 건 슬랙이다. ERP 안에만 띄워 두면 안 본다.
   옛 erp.html 의 notifyDoc 을 그대로 옮겼다.

   글 짓는 건 전부 여기(순수 함수)에 있고, 보내는 건 send.ts 다. */

import { DOC_KIND_LABEL, type Doc } from '../docs/doc'
import { applySchema, isApply, leaveDays } from '../docs/apply'
import { expTotal } from '../docs/preview'
import { num, won, today } from '../format'
import { appLink, ymdKo, type Say, type SlackConf, type SlackKind } from './conf'

export type DocMove = 'submit' | 'approve' | 'reject' | 'edit'

export interface DocSayCtx {
  /** uid → 이름 */
  nameOf: (uid: string) => string
  /** uid → 메일. 결재는 당사자 일이라 채널에 다 뿌리지 않고 쪽지로 보낸다. */
  mailOf: (uid: string) => string
  /** 지금 움직인 사람의 이름 */
  me: string
  /** 알림 링크에 쓸 주소 (설정에 없으면 지금 열어둔 주소) */
  here: string
}

export function docLabel(d: Doc): string {
  return (d.subject as string) || d.title || '문서'
}

/** 결재선을 「김준철 → 최현영」으로. 끝난 사람은 ✓, 반려는 ✗ 를 붙인다. */
export function lineText(d: Doc, nameOf: (u: string) => string): string {
  return (d.steps ?? [])
    .map(
      (x) =>
        nameOf(x.uid) +
        (x.state === 'approved' ? ' ✓' : x.state === 'rejected' ? ' ✗' : ''),
    )
    .join(' → ')
}

/** 문서 종류마다 알림에 넣을 줄. 종류를 봐야 알 수 있는 것만 넣는다. */
export function docRows(d: Doc, nameOf: (u: string) => string): [string, unknown][] {
  const rows: [string, unknown][] = [['제목', d.title || docLabel(d)]]
  if (d.type === 'expense') {
    rows.push([
      '금액',
      won(expTotal(d)) + (d.payee ? ' · 받는 사람 ' + String(d.payee) : ''),
    ])
  } else if (isApply(d)) {
    const A = applySchema(d.type)
    if (A?.days) {
      rows.push([
        '기간',
        String(d.from ?? '') +
          ' ~ ' +
          String(d.to ?? '') +
          ' · ' +
          leaveDays(d) +
          '일' +
          (d.kind ? ' · ' + String(d.kind) : ''),
      ])
    } else if (A?.sum && num(d[A.sum], 0) > 0) {
      rows.push(['예상 금액', won(num(d[A.sum], 0))])
    }
  } else if (d.type === 'official') {
    rows.push(['수신', String(d.to ?? '') || '—'])
  }
  rows.push(['결재선', lineText(d, nameOf) || '—'])
  return rows
}

/** 아직 도장을 안 찍은 사람들. 맨 앞이 지금 차례다. */
export function waitingUids(d: Doc): string[] {
  return (d.steps ?? [])
    .filter((x) => x.state !== 'approved' && x.state !== 'rejected')
    .map((x) => x.uid)
}

/** 이 움직임을 슬랙에 어떻게 적을지. 보낼 게 없으면 null. */
export function docSay(
  d: Doc,
  move: DocMove,
  ctx: DocSayCtx,
  sl: SlackConf,
): { kind: SlackKind; say: Say } | null {
  const kindName = DOC_KIND_LABEL[d.type] ?? '문서'
  const who = ctx.nameOf(d.drafter ?? '')
  const rows = docRows(d, ctx.nameOf)
  const waiting = waitingUids(d)
  const turn = waiting[0]
  const link = appLink(sl, ctx.here, 'docs/d/' + d.id)

  if (move === 'submit') {
    return {
      kind: 'ask',
      say: {
        what: kindName,
        sub: ymdKo(d.date || today()) + ' · 기안 ' + who,
        rows,
        link,
        cta: '결재하러 가기',
        to: turn ? ctx.mailOf(turn) : '',
      },
    }
  }
  if (move === 'approve') {
    if (!waiting.length) {
      return {
        kind: 'ok',
        say: {
          what: kindName,
          sub: '기안 ' + who + ' · 마지막 승인 ' + ctx.me,
          rows,
          link,
          foot: d.type === 'expense' ? '지급 처리를 기다립니다.' : '',
          to: ctx.mailOf(d.drafter ?? ''),
        },
      }
    }
    /* 다음 사람 차례다. 이 한 줄이 없으면 앞사람이 승인한 걸 뒷사람이
       모른다 — ERP 를 켜 봐야 안다. */
    return {
      kind: 'ask',
      say: {
        what: kindName,
        sub: ctx.me + ' 님이 승인했습니다 · 기안 ' + who,
        rows,
        link,
        cta: '결재하러 가기',
        to: ctx.mailOf(turn),
      },
    }
  }
  if (move === 'reject') {
    return {
      kind: 'no',
      say: {
        what: kindName,
        sub: ctx.me + ' 님이 반려했습니다 · 기안 ' + who,
        rows,
        link,
        cta: '다시 작성하기',
        to: ctx.mailOf(d.drafter ?? ''),
      },
    }
  }
  if (move === 'edit') {
    /* 결재가 돌기 시작한 뒤에 내용이 바뀌면, 이미 도장을 찍은 사람이
       무엇에 찍었는지 달라진다. 그건 반드시 알려야 한다. */
    return {
      kind: 'edit',
      say: {
        what: docLabel(d),
        sub: ctx.me + ' 님이 결재 중인 문서를 고쳤습니다',
        rows,
        link,
        cta: '바뀐 내용 보기',
      },
    }
  }
  return null
}
