/* ─── 증빙 ───
   영수증·견적서·이체확인증. 결산과 감사 때 문서 한 장으로 끝나려면
   돈이 나간 근거가 그 문서에 같이 붙어 있어야 한다.

   파일 자체는 Supabase 보관함(evidence 버킷)에 들어가고, 문서에는
   경로와 아주 작은 미리보기만 남는다. 파일을 JSON 안에 넣으면
   문서함을 열 때마다 전부 따라 내려와서 느려진다 (supabase/storage.sql).

   erp.html 에서 그대로 옮겼다. */

import { docStatus, type Doc } from './doc'
import { payState } from '../acct/pay'

/** 문서 한 장당 */
export const EV_MAX = 12
/** 한 개 MB */
export const EV_SIZE = 14

export interface EvFile {
  /** 보관함 안의 경로. 체험 모드에는 없다. */
  p?: string
  /** 원래 파일 이름 */
  n: string
  /** MIME */
  t?: string
  /** 바이트 */
  s?: number
  /** 아주 작은 미리보기 (사진만) */
  th?: string
  /** 체험 모드에서 파일 그 자체 */
  u?: string
  by?: string
  at?: string
}

export function evFiles(d: Doc | null | undefined): EvFile[] {
  return ((d?.files as EvFile[] | undefined) ?? []).filter(Boolean)
}

/** 지금 이 문서에 파일을 붙일 수 있는가.
 *  작성중이면 기안자(와 관리자). 지출결의서는 승인 뒤에도 회계가
 *  이체확인증을 붙여야 한다 — 공문은 이미 나간 문서라 손대지 않는다. */
export function canAttach(
  d: Doc,
  uid: string,
  o: { isAdmin: boolean; isAccounting: boolean },
): boolean {
  const st = docStatus(d)
  if (st === 'draft') return d.drafter === uid || o.isAdmin
  if (st === 'approved' && d.type === 'expense') return o.isAccounting || o.isAdmin
  return false
}

/** 올린 사람만 지운다. 지급이 끝난 건의 증빙은 관리자만 건드린다 —
 *  돈이 나간 근거라 나중에 조용히 사라지면 안 된다. */
export function canDeleteFile(
  d: Doc,
  m: EvFile,
  uid: string,
  o: { isAdmin: boolean; isAccounting: boolean },
): boolean {
  if (!canAttach(d, uid, o)) return false
  if (!(m.by === uid || o.isAdmin)) return false
  if (payState(d) === 'paid' && !o.isAdmin) return false
  return true
}

export function kb(n: unknown): string {
  const v = Number(n) || 0
  return v >= 1048576
    ? (v / 1048576).toFixed(1) + 'MB'
    : Math.max(1, Math.round(v / 1024)) + 'KB'
}

/** 공문은 올린 파일이 그대로 「붙임」 한 줄이 된다.
 *  사람이 다시 치게 두지 않는다. */
export function attLines(added: EvFile[]): { t: string }[] {
  return added.map((m) => ({
    t: String(m.n || '파일').replace(/\.[a-z0-9]+$/i, '') + ' 1부.',
  }))
}

/** 보관함이 거절할 때 돌아오는 말은 사람이 읽을 것이 못 된다.
 *  무엇을 해야 하는지로 바꿔서 보여준다. */
export function uploadError(raw: string): string {
  if (/bucket not found|no such bucket/i.test(raw)) {
    return '증빙 보관함(evidence)이 없습니다. supabase/storage.sql 을 한 번 실행해 주세요.'
  }
  if (/row-level security|violates|policy|unauthorized|not authorized|403/i.test(raw)) {
    return (
      '보관함에 올릴 권한이 없습니다. supabase/storage.sql 을 다시 실행해 주세요. (받은 내용: ' +
      raw +
      ')'
    )
  }
  if (/payload too large|413|exceeded the maximum/i.test(raw)) {
    return '파일이 보관함 한도를 넘었습니다.'
  }
  if (/jwt|token|expired/i.test(raw)) {
    return '로그인이 만료되었습니다. 새로고침한 뒤 다시 올려주세요.'
  }
  return raw
}

export function overLimit(have: number, adding: number): string {
  return have + adding > EV_MAX
    ? `증빙은 문서 한 장에 ${EV_MAX}개까지입니다`
    : ''
}
