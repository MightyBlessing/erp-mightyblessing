/* docs 테이블에 들어가는 자료들의 모양.
   지금까지는 아무 모양이나 들어갈 수 있었다. 여기 적어두면
   잘못된 키를 쓸 때 편집기가 먼저 잡아준다. */

/** docs 테이블의 collection 이름들. 새 collection은 여기 먼저 적는다. */
export type Collection =
  | 'events'
  | 'docs'
  | 'ledger'
  | 'banks'
  | 'people'
  | 'approvals'
  | 'config'
  | 'budgets'
  | 'withholding'
  | 'profiles'
  | 'notifs';

/** 돈은 전부 원 단위 정수로 다룬다. 소수점을 쓰면 반올림이 어긋난다. */
export type Won = number;
/** 'YYYY-MM-DD' */
export type Ymd = string;
/** 'YYYY-MM' */
export type Ym = string;

/* ── 행사 정산 ── */

export type EventStatus =
  | 'draft'
  | 'submitted'
  | 'acct'
  | 'team'
  | 'ceo'
  | 'paid'
  | 'rejected';

export interface EventMember {
  /** people collection의 id */
  pid?: string;
  name: string;
  role?: string;
  /** 지급액(실지급, 전액) */
  pay: Won;
  days?: number;
  memo?: string;
}

export interface MbEvent {
  id: string;
  name: string;
  on?: Ymd;
  place?: string;
  status: EventStatus;
  members: EventMember[];
  /** 지급 완료 처리한 날 */
  paidOn?: string;
  /** 지급에 쓴 통장 id */
  payBank?: string;
  memo?: string;
  createdBy?: string;
  createdAt?: string;
}

/* ── 회계장부 ── */

export interface LedgerRow {
  id: string;
  on: Ymd;
  dir: 'in' | 'out';
  amt: Won;
  /** banks collection의 id */
  bank: string;
  /** 어디서 생긴 줄인지. 행사면 'ev:<eventId>' */
  src?: string;
  ev?: string;
  biz?: string;
  item?: string;
  party?: string;
  memo?: string;
  way?: string;
  note?: string;
}

export interface Bank {
  id: string;
  name: string;
  no?: string;
  owner?: string;
  /** 시작 잔액 */
  opening?: Won;
}

/* ── 사람 ── */

export interface Person {
  id: string;
  name: string;
  phone?: string;
  bank?: string;
  bankNo?: string;
  memo?: string;
}

/** members 테이블(= 로그인하는 직원). docs가 아니라 별도 테이블이다. */
export interface Member {
  uid: string;
  name?: string;
  email?: string;
  role?: 'admin' | 'acct' | 'member';
}

/* ── 전자결재 ── */

export type DocKind =
  | 'official'
  | 'expense'
  | 'purchase'
  | 'goods'
  | 'trip'
  | 'general';

export type DocStatus = 'draft' | 'progress' | 'approved' | 'rejected';

export interface MbDoc {
  id: string;
  kind: DocKind;
  title: string;
  status: DocStatus;
  body?: Record<string, unknown>;
  amount?: Won;
  createdBy?: string;
  createdAt?: string;
}

/** approvals collection. id는 `${targetId}__${kind}__${uid}` 꼴이다. */
export interface Approval {
  id: string;
  ok: boolean;
  at: string;
  by: string;
  memo?: string;
}
