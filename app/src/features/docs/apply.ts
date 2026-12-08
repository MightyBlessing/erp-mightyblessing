/* ─── 신청서 서식 ───
   결재 틀(결재선·승인·반려·이력)은 공문·지출결의서와 똑같이 쓰고,
   서식마다 다른 건 '어떤 칸이 있느냐' 뿐이다. 그래서 칸 목록만 적는다.
   서식을 하나 더 만들 때 화면을 새로 그릴 일이 없다.

   t  text · d 날짜 · n 숫자(원) · a 여러 줄 · s 고르기(o: 보기)
   r  꼭 채워야 하는 칸                        — erp.html 에서 그대로 옮김 */

import type { Doc } from './doc'

export type FieldType = 't' | 'd' | 'n' | 'a' | 's'

export interface ApplyField {
  k: string
  l: string
  t: FieldType
  r?: 1
  ph?: string
  /** 고르기 칸의 보기. 계정과목처럼 설정에서 오는 건 화면에서 채운다. */
  o?: string[]
}

export interface ApplySchema {
  /** 금액으로 셀 칸 */
  sum?: string
  /** 일수를 따로 보여줄 서식인가 (휴가) */
  days?: 1
  f: ApplyField[]
}

export const ACCOUNTS_DEF = [
  '사례비', '인건비', '임차료', '장비·대여', '재료비',
  '인쇄·홍보', '교통비', '식비', '수수료', '기타',
]

export const APPLY: Record<string, ApplySchema> = {
  purchase: {
    sum: 'amount',
    f: [
      { k: 'item', l: '구매 품목', t: 't', r: 1, ph: '예: 무선 마이크 2대' },
      { k: 'vendor', l: '거래처 / 구입처', t: 't' },
      { k: 'amount', l: '예상 금액', t: 'n', r: 1 },
      { k: 'when', l: '구매 예정일', t: 'd' },
      { k: 'acct', l: '계정과목', t: 's', o: ACCOUNTS_DEF },
      { k: 'why', l: '필요한 이유', t: 'a', r: 1, ph: '왜 필요한지, 없으면 어떤 일이 생기는지' },
      { k: 'note', l: '비고', t: 'a' },
    ],
  },
  goods: {
    sum: 'amount',
    f: [
      { k: 'item', l: '신청 물품', t: 't', r: 1 },
      { k: 'qty', l: '수량', t: 't', ph: '예: 2대 · 10권' },
      { k: 'amount', l: '예상 금액', t: 'n' },
      { k: 'when', l: '필요한 날짜', t: 'd' },
      { k: 'where', l: '사용처 / 보관처', t: 't', ph: '예: 컨테이너 · 사무실' },
      { k: 'why', l: '사용 목적', t: 'a', r: 1 },
      { k: 'note', l: '비고', t: 'a' },
    ],
  },
  trip: {
    sum: 'amount',
    f: [
      { k: 'where', l: '출장지', t: 't', r: 1 },
      { k: 'from', l: '출발일', t: 'd', r: 1 },
      { k: 'to', l: '복귀일', t: 'd', r: 1 },
      { k: 'with', l: '동행자', t: 't', ph: '없으면 비워두세요' },
      { k: 'move', l: '이동 수단', t: 't', ph: '예: KTX · 자차 · 렌터카' },
      { k: 'amount', l: '예상 경비', t: 'n' },
      { k: 'why', l: '출장 목적', t: 'a', r: 1 },
      { k: 'note', l: '비고', t: 'a' },
    ],
  },
  general: {
    f: [
      { k: 'why', l: '품의 내용', t: 'a', r: 1, ph: '무엇을 하려는지' },
      { k: 'effect', l: '기대 효과', t: 'a' },
      { k: 'when', l: '시행 예정일', t: 'd' },
      { k: 'amount', l: '관련 금액', t: 'n', ph: '없으면 비워두세요' },
      { k: 'note', l: '비고', t: 'a' },
    ],
  },
}

/* 휴가는 쓰지 않기로 했다. 새로 만들 수는 없지만, 시험 삼아 만들어 둔
   문서가 열리지도 않으면 지울 수도 없다. 그려주기만 한다. */
export const APPLY_OLD: Record<string, ApplySchema> = {
  leave: {
    days: 1,
    f: [
      {
        k: 'kind', l: '휴가 종류', t: 's', r: 1,
        o: ['연차', '반차(오전)', '반차(오후)', '병가', '경조사', '공가', '무급', '기타'],
      },
      { k: 'from', l: '시작일', t: 'd', r: 1 },
      { k: 'to', l: '종료일', t: 'd', r: 1 },
      { k: 'why', l: '사유', t: 'a' },
      { k: 'backup', l: '업무 인계자', t: 't', ph: '자리를 비우는 동안 맡아줄 사람' },
      { k: 'tel', l: '비상 연락처', t: 't' },
    ],
  },
}

export function applySchema(t: string | undefined): ApplySchema | null {
  if (!t) return null
  return APPLY[t] ?? APPLY_OLD[t] ?? null
}

export function isApply(d: Doc | null | undefined): boolean {
  return Boolean(d && applySchema(d.type))
}

/** 휴가 일수. 반차는 0.5일로 센다. */
export function leaveDays(d: Doc): number {
  const from = String(d.from ?? '')
  const to = String(d.to ?? '')
  if (!from || !to) return 0
  const a = new Date(from + 'T00:00:00')
  const b = new Date(to + 'T00:00:00')
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || b < a) return 0
  if (String(d.kind ?? '').startsWith('반차')) return 0.5
  return Math.round((b.getTime() - a.getTime()) / 86400000) + 1
}
