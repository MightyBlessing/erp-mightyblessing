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
  /** 정상 참석 일수 (15만). 옛 정산은 w 체크 하나가 하루였다. */
  days?: number | string;
  /** 부분 참석 일수 (10만) */
  d2?: number | string;
  /** 예외적 지원 일수 (5만) */
  d3?: number | string;
  w?: boolean;
  /** 대표가 기여도를 보고 직접 적은 금액. 비어 있으면 계산에 맡긴다. */
  fix?: number | string;
  /** 원천세를 안 붙이는 사람. 계산서를 끊는 사업자가 그렇다.
   *  붙는 쪽이 기본이라 끄는 쪽만 적어 둔다 — 그래야 옛 정산이
   *  지금까지와 똑같이 계산된다. */
  nowh?: boolean;
  memo?: string;
}

/** 행사에 실제로 들어온 돈 한 줄. 통장(bank)을 고르면 장부에도 같이 들어간다. */
export interface Rcv {
  id: string;
  on: Ymd;
  amt: Won;
  /** banks collection 의 id. 비면 장부에 안 넣는다. */
  bank?: string;
  memo?: string;
  by?: string;
  at?: string;
}

export interface MbEvent {
  approvalRound?: string;
  id: string;
  name: string;
  on?: Ymd;
  place?: string;
  status: EventStatus;
  members: EventMember[];

  /* ── 잔여액을 어떻게 잡는가 ──
     'calc' 면 수입 − 운영비 − 세금으로 센다. 그 밖이면 net 을 그대로 쓴다.
     어느 쪽이든 compute() 가 net 하나로 모아서 나머지를 계산한다. */
  /* 'calc' 만 뜻이 있다. 그 밖의 값(없음·'direct'·옛 자료에 든 무엇이든)은
     전부 「직접 입력」으로 본다 — 옛 행사에 뭐가 들어 있을지 모르는데
     좁게 적어 두면 그 행사가 화면에서 열리지 않는다. */
  mode?: string;
  /** 행사 수입 (mode==='calc') */
  rev?: Won;
  /** 운영비. 당일 일급은 여기 넣지 않는다 — 사례비 예산에서 나간다. */
  opex?: Won;
  tax?: Won;
  /** 잔여액을 직접 적는 경우 */
  net?: Won;

  /* ── 계산 설정 ── 한 행사에 한 번 정하고 다시 안 보는 값들 */
  /* ── 일급 세 단계 (2026-12-11 규정안) ──
     셋업일과 당일을 각각 산정한다. 비워 두면 15/10/5만 원. */
  /** 정상 참석 일급 (1인) */
  rate?: Won;
  /** 부분 참석 일급 (1인) */
  rate2?: Won;
  /** 예외적 지원 일급 (1인) */
  rate3?: Won;
  /** 사례비 배정 비율 (%) */
  ratio?: number;
  /** 준비 사례비 1인 상한 */
  cap?: Won;
  /** 배분 단위 (내림) */
  unit?: number;

  /** 실제로 들어온 돈. 받기로 한 돈(rev)과 다르면 미수금이다. */
  rcvs?: Rcv[];
  /** 이 채널에서 /지출 을 치면 이 행사로 달린다 */
  slackCh?: string;
  /** 총괄표 세부항목 앞에 붙는 행사 코드 (260523_WELOVE화해).
   *  회계 시트에서 온 과거 줄은 ev 가 비어 있어서, 이 코드가 같은
   *  행사라는 유일한 표시다. */
  code?: string;
  updatedAt?: string;
  /** 지급 완료 처리한 날 */
  paidOn?: string;
  /** 지급에 쓴 통장 id */
  payBank?: string;
  memo?: string;
  createdBy?: string;
  createdAt?: string;
  /** 결재가 도는 동안 무엇이 바뀌었는지. 옛 erp.html 이 쌓던 모양을
   *  그대로 쓴다 — 같은 DB 라 옛 행사에 이미 들어 있는 줄이 있다. */
  log?: { at: string; by: string; fields: { k: string; l: string; from: string; to: string }[] }[];
}

/* ── 회계장부 ── */

export interface LedgerRow {
  id: string;
  on: Ymd;
  /** 귀속 월 (1~12). 회계 시트의 「월별」 칸이다.
   *  돈이 오간 날과 그 돈이 속한 달은 자주 다르다 — 4 월 행사비를
   *  3 월에 미리 보내고 6 월에 정산받는 식이다. 시트의 총괄표가
   *  이 칸으로 묶으므로, 이게 없으면 ERP 와 시트 숫자가 안 맞는다.
   *  비어 있으면 on 의 달로 본다. */
  ym?: number;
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
  /** 이 사람의 ERP 계정(members.uid). 명부와 계정을 잇는 끈은 이 한 칸뿐이다.
   *  비어 있으면 정산표에 이름은 올라 있는데 「팀원 확인」을 누를 수가 없다. */
  uid?: string;
  phone?: string;
  email?: string;
  bank?: string;
  /** 계좌번호. 옛 ERP 가 'acct' 로 넣어 둬서 그 이름을 그대로 쓴다. */
  acct?: string;
  /** 지급명세서에 신고하는 역할 */
  taxRole?: string;
  note?: string;
  /** 옛 이름. 실제 자료에는 거의 없다 — acct 를 쓴다. */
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
