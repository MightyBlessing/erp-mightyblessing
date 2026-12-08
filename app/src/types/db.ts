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
  | 'notifs'
  | 'adv';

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
  /** 이름. 필드 이름이 n 인 것은 옛 정산표를 그대로 이어받아서다. */
  n?: string;
  /** 공연 당일 역할 */
  r?: string;
  /** 사전 준비에서 한 일 */
  p?: string;
  /** 일한 날 수. 옛 정산은 w 체크 하나가 하루였다. */
  days?: number | string;
  w?: boolean;
  /** 대표가 기여도를 보고 직접 적은 금액. 비어 있으면 계산에 맡긴다. */
  fix?: number | string;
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
  /** 'move' 는 통장 사이 이동이다. 수입도 지출도 아니라서
   *  집계에서는 빼고 세고, 잔액에서는 보낸 쪽을 빼고 받은 쪽에 더한다. */
  dir: 'in' | 'out' | 'move';
  amt: Won;
  /** banks collection의 id. 이동일 때는 보낸 통장. */
  bank: string
  /** 이동일 때 받은 통장 */
  to?: string;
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
