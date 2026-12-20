/* ─── 공문·지출결의서·신청서 미리보기 ───
   erp.html 에서 그대로 옮겨왔다. 다시 쓰지 않았다 — 이 글자들이 곧
   종이에 찍히는 것이라, 한 글자라도 달라지면 지금까지 나간 공문과
   모양이 어긋난다.

   리액트 컴포넌트로 바꾸지 않은 이유도 같다. PDF 와 인쇄는 화면 밖
   칸(#printroot)에 이 HTML 을 그대로 꽂아 놓고 높이를 재서 장을
   나눈다 (paginate). 문자열이어야 그 길이 하나로 끝난다. */

import { esc, num, won, ymd, ymLabel } from '../format'
import { applySchema, isApply, leaveDays } from './apply'
import { docStatus, docKind, PAYROLL_FORM, type Doc, type Step } from './doc'
import logoFallback from '../../assets/logo.png'

/* ── 어떻게 결제했는가 ──
   「마블 카드로 결제한 건지 돈으로 쓴 건지를 적게끔」 — 2026-12-13 회의.
   「개인 대납」이 없어서, 자기 돈으로 쓰고 돌려받는 건을 「현금」으로
   적을 수밖에 없었다. 그러면 돌려줄 돈인지 아닌지가 장부에서 안 보인다.
   키는 바꾸지 않는다 — 이미 적힌 문서의 뜻이 달라진다. */
export const METHODS: Record<string, string> = {
  bank: '계좌이체',
  card: '마블 법인카드',
  cash: '현금',
  adv: '개인 대납 (돌려받기)',
}

export const OV_LETTER = ['가', '나', '다', '라', '마', '바', '사', '자']

/** 미리보기를 그리는 데 필요한, 문서 바깥의 것들.
 *  로고와 직인은 config 에 들어 있고, 이름은 명부에서 온다. */
export interface PreviewCtx {
  /** config/logo 의 dataUrl. 없으면 저장소에 같이 둔 기본 로고를 쓴다. */
  logo?: string | null
  /** config/seal 의 dataUrl. 없으면 「직인 미등록」이라고 적힌다. */
  seal?: string | null
  nameOf: (uid: string) => string
  /** 지출결의서의 행사 이름 */
  eventName?: (id: string) => string
}

function stepRole(x: Step, i: number): string {
  if (x && x.role === 'coop') return '협조'
  return i === 0 ? '기안' : '결재'
}

/* 전역 table{width:100%} 이 있어서 width 를 안 적으면 한 칸짜리 표가
   문서 폭을 다 먹는다.
   띄우지(float) 않는다. 띄우면 가운데 정렬한 제목 위로 올라앉는다.
   종이 문서도 결재란은 제목 위, 오른쪽에 따로 놓는다. */
function signBox(d: Doc, ctx: PreviewCtx): string {
  const L = d.steps ?? []
  if (!L.length) return ''
  const th =
    'padding:4px 10px;border:1px solid #bbb;background:var(--bg);' +
    'font-size:11.5px;font-weight:600;color:#555;text-align:center'
  const td =
    'padding:10px;border:1px solid #bbb;text-align:center;font-size:13px;height:40px;min-width:68px;white-space:nowrap'
  const tdd =
    'padding:3px 10px;border:1px solid #bbb;text-align:center;font-size:11px;color:#777'
  return (
    '<div style="text-align:right;margin:6px 0 2px">' +
    '<table style="width:auto;display:inline-table;border-collapse:collapse">' +
    '<tr>' +
    L.map((x, i) => '<th style="' + th + '">' + stepRole(x, i) + '</th>').join('') +
    '</tr>' +
    '<tr>' +
    L.map(
      (x) =>
        '<td style="' + td + '">' + esc(ctx.nameOf(x.uid)) +
        (x.state === 'approved'
          ? ' <span style="color:var(--accent-ink)">(인)</span>'
          : x.state === 'rejected'
            ? ' <span style="color:var(--bad)">(반려)</span>'
            : '') +
        '</td>',
    ).join('') +
    '</tr>' +
    '<tr>' +
    L.map((x) => '<td style="' + tdd + '">' + esc(x.at ? ymd(x.at) : '') + '</td>').join('') +
    '</tr>' +
    '</table></div>'
  )
}

/** 원본 공문의 머리: 왼쪽에 로고, 가운데에 큰 기관명. */
function docHead(title: string, ctx: PreviewCtx): string {
  return (
    '<div class="dhead">' +
    '<img class="lg" src="' + esc(ctx.logo || logoFallback) + '" alt="마이티블레싱" ' +
    'onerror="this.style.display=\'none\'">' +
    '<span class="org">' + esc(title) + '</span></div>'
  )
}

/* 직인은 최종 승인된 문서에만 찍힌다. 그 전에는 자리만 표시한다. */
function sealMark(d: Doc, ctx: PreviewCtx): string {
  if (docStatus(d) !== 'approved') return '<span class="seal">직인<br>위치</span>'
  if (ctx.seal) return '<img class="sealimg" src="' + esc(ctx.seal) + '" alt="직인">'
  return '<span class="seal">직인<br>미등록</span>'
}

/* 원본 공문은 본문 끝에 붙임 목록을 적고 그 뒤에 바로 '끝.'을 붙인다.
   붙임이 없으면 '끝.'만 오른쪽에 온다. */
function attBlock(d: Doc): string {
  const L = ((d.att as { t?: string }[] | undefined) ?? [])
    .map((x) => String((x && x.t) || '').trim())
    .filter(Boolean)
  if (!L.length) return '<div class="end">끝.</div>'
  if (L.length === 1)
    return '<div class="att"><b>붙임</b><span>' + esc(L[0]) + '　　끝.</span></div>'
  return (
    '<div class="att"><b>붙임</b><span>' +
    L.map((t, i) => i + 1 + '. ' + esc(t) + (i === L.length - 1 ? '　　끝.' : '')).join('<br>') +
    '</span></div>'
  )
}

export function docPreview(d: Doc, ctx: PreviewCtx): string {
  const ov = ((d.ov as { k?: string; v?: string }[] | undefined) ?? []).filter(
    (r) => (r.k ?? '').trim() || (r.v ?? '').trim(),
  )
  const paras = (d.paras as string[] | undefined) ?? []
  return (
    '<div class="doc">' +
    docHead('마이티블레싱', ctx) +
    '<hr>' +
    '<div class="to"><i>□</i><b>수 신</b><span>' + esc(d.to || '—') + '</span></div>' +
    '<div class="to"><i>□</i><b>참 조</b><span>' + esc(d.cc || '—') + '</span></div>' +
    '<div class="to"><i>□</i><b>제 목</b><span>' + esc(d.subject || '—') +
    '</span></div><hr class="thin">' +
    '<ol class="body">' +
    paras.map((p) => '<li>' + esc(p).replace(/\r\n?|\n/g, '<br>') + '</li>').join('') +
    '</ol>' +
    (ov.length
      ? '<table class="ov">' +
        ov
          .map(
            (r, i) =>
              '<tr><th>' + (OV_LETTER[i] ? OV_LETTER[i] + '. ' : '') + esc(r.k) + '</th>' +
              '<td>' + esc(r.v).replace(/\r\n?|\n/g, '<br>') + '</td></tr>',
          )
          .join('') +
        '</table>'
      : '') +
    '<div class="tail">' +
    attBlock(d) +
    '<div class="sign"><span class="nm">' + esc(d.signer || '') +
    (d.seal !== false ? sealMark(d, ctx) : '') +
    '</span></div>' +
    ((d.scope || 'out') === 'in'
      ? '<hr class="thin"><div class="issue"><b>시행</b><span>' +
        esc(d.no || '') + ' (' + esc(d.date || '') + ')</span></div>'
      : '<hr class="thin">' +
        '<div class="issue"><b>시행</b><span>' + esc(d.no || '') + ' (' + esc(d.date || '') +
        ')</span>' +
        '<b>우</b><span>' + esc(d.addr || '') + '</span>' +
        '<b>전화</b><span>' + esc(d.tel1 || '') + (d.tel2 ? ' · ' + esc(d.tel2) : '') + '</span>' +
        '<b>메일</b><span>' + esc(d.email || '') + '</span></div>') +
    '</div>' +
    '</div>'
  )
}

export interface ExpenseItem {
  name?: string
  qty?: number | string
  price?: number | string
  note?: string
}

export function expTotal(d: Doc): number {
  return ((d.items as ExpenseItem[] | undefined) ?? []).reduce(
    (a, it) => a + num(it.qty, 0) * num(it.price, 0),
    0,
  )
}

/** 이 문서의 금액. 목록과 대시보드가 같은 수를 보여야 한다 —
 *  지출결의서는 내역의 합이고, 신청서는 서식이 정한 칸(sum)이다. */
export function docAmount(d: Doc): number {
  if (d.type === 'expense') return expTotal(d)
  const A = applySchema(d.type)
  if (A?.sum) return num(d[A.sum], 0)
  return num(d.amount, 0)
}

export function expensePreview(d: Doc, ctx: PreviewCtx): string {
  const st = docStatus(d)
  const rows = ((d.items as ExpenseItem[] | undefined) ?? [])
    .filter((it) => (it.name ?? '').trim() || num(it.price, 0))
    .map(
      (it, i) =>
        '<tr><td class="num">' + (i + 1) + '</td><td>' + esc(it.name) +
        '</td><td class="num">' + num(it.qty, 0) + '</td>' +
        '<td class="num">' + won(num(it.price, 0)) + '</td>' +
        '<td class="num">' + won(num(it.qty, 0) * num(it.price, 0)) + '</td>' +
        '<td>' + esc(it.note || '') + '</td></tr>',
    )
    .join('')
  const evName = d.eventId && ctx.eventName ? ctx.eventName(String(d.eventId)) : ''
  const pay = d.form === PAYROLL_FORM
  return (
    '<div class="doc">' +
    /* 월급도 지출결의서를 타고 가지만, 종이에까지 「지출결의서」라고
       찍히면 묶어 둔 서류철에서 한 달치 월급과 밥값이 구분되지 않는다.
       「급여명세서」는 근로기준법이 근로자에게 주라고 정한 다른 서류라
       그 이름은 쓰지 않는다 — 이건 결재받아 돈을 내보내는 종이다. */
    docHead(pay ? '급 여 지 급 서' : '지 출 결 의 서', ctx) +
    '<hr>' +
    signBox(d, ctx) +
    '<div class="to"><b>문서번호</b>' + esc(d.no || '—') + '</div>' +
    '<div class="to"><b>기안일자</b>' + esc(d.date || '—') + '</div>' +
    /* 기안자 칸이 아예 없었다 (2026-12-20).
       공문과 신청서 종이에는 기안자가 찍히는데 지출결의서에만 없었다.
       돈을 돌려받을 사람이 누군지가 빠진 종이가 결재를 돌고 지급까지
       끝났다. 나중에 장부를 거슬러 볼 때 이 돈을 누가 썼는지를
       종이만 보고는 알 수 없다. */
    '<div class="to"><b>기　안　자</b>' +
    esc(d.drafter ? ctx.nameOf(String(d.drafter)) || '—' : '—') + '</div>' +
    /* 월급에는 행사가 없다. 빈 칸으로 두면 「행사를 안 적었나」로
       읽힌다 — 그 자리에 어느 달치인지를 적는다. */
    (pay
      ? '<div class="to"><b>귀　속　월</b>' + esc(ymLabel(String(d.ym ?? ''))) + '</div>'
      : '<div class="to"><b>행　　사</b>' + esc(evName || '—') + '</div>') +
    '<div class="to"><b>계정과목</b>' + esc(d.account || '—') + '</div>' +
    '<div class="to"><b>지급수단</b>' + esc(METHODS[String(d.method ?? '')] || '—') + '</div>' +
    '<div class="to"><b>받는사람</b>' + esc(d.payee || '—') +
    (d.payeeBank ? ' (' + esc(d.payeeBank) + ' ' + esc(d.payeeAcct || '') + ')' : '') +
    '</div>' +
    '<hr class="thin">' +
    '<table class="ov" style="margin-top:14px"><thead><tr><th style="width:26px">№</th>' +
    '<th style="width:auto">항목</th><th style="width:42px">수량</th><th style="width:84px">단가</th>' +
    '<th style="width:94px">금액</th><th style="width:100px">비고</th></tr></thead>' +
    '<tbody>' +
    (rows || '<tr><td colspan="6" style="text-align:center;color:#8a8f97">내역 없음</td></tr>') +
    '</tbody>' +
    '<tfoot><tr><th colspan="4" style="text-align:right">합　계</th>' +
    '<th class="num" style="font-family:var(--font-num)">' + won(expTotal(d)) +
    '</th><th></th></tr></tfoot></table>' +
    (d.note ? '<p style="margin:12px 0 0;white-space:pre-wrap">' + esc(d.note) + '</p>' : '') +
    '<div class="end" style="text-align:left;margin-top:14px">' +
    '위와 같이 지출하고자 하오니 결재하여 주시기 바랍니다.</div>' +
    '<div class="sign"><span class="nm">마이티블레싱대표' +
    (st === 'approved' ? sealMark(d, ctx) : '') +
    '</span></div>' +
    '</div>'
  )
}

export function applyPreview(d: Doc, ctx: PreviewCtx): string {
  const A = applySchema(d.type) ?? { f: [] }
  const rows = A.f
    .map((f) => {
      let v: unknown = d[f.k]
      if (f.t === 'n') v = num(v, 0) ? won(num(v, 0)) : ''
      const s = String(v ?? '').trim()
      return (
        '<tr><th style="width:130px;text-align:left;background:var(--bg)">' + esc(f.l) + '</th>' +
        '<td style="white-space:pre-wrap">' +
        (s ? esc(s) : '<span style="color:var(--zero)">—</span>') +
        '</td></tr>'
      )
    })
    .join('')
  let extra = ''
  if (A.days) {
    const n = leaveDays(d)
    extra =
      '<tr><th style="text-align:left;background:var(--bg)">일수</th>' +
      '<td><b>' + (n ? n + '일' : '—') + '</b></td></tr>'
  }
  return (
    '<div class="doc">' +
    docHead('마이티블레싱', ctx) +
    '<hr>' +
    signBox(d, ctx) +
    '<h1 style="text-align:center;font-size:19px;margin:18px 0 6px">' +
    esc(docKind(d)) + '</h1>' +
    '<p style="text-align:center;color:#666;font-size:12.5px;margin:0 0 16px">' +
    esc(d.no || '') + (d.date ? ' · ' + esc(d.date) : '') + '</p>' +
    '<table style="width:100%;border-collapse:collapse" class="prev">' +
    '<tr><th style="width:130px;text-align:left;background:var(--bg)">기안자</th><td>' +
    esc(ctx.nameOf(String(d.drafter ?? ''))) + '</td></tr>' +
    rows +
    extra +
    '</table>' +
    '</div>'
  )
}

export function previewHTML(d: Doc, ctx: PreviewCtx): string {
  if (d.type === 'expense') return expensePreview(d, ctx)
  if (isApply(d)) return applyPreview(d, ctx)
  return docPreview(d, ctx)
}

export function docFileName(d: Doc): string {
  const nm = [
    String(d.no ?? '').replace(/[\\/:*?"<>|]/g, '-'),
    String(d.subject ?? d.title ?? '문서'),
  ]
    .filter(Boolean)
    .join(' ')
  return nm.replace(/\s+/g, ' ').trim()
}
