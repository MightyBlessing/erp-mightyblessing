/* ─── 새 문서의 속 ───
   지금까지 새 문서는 제목·번호·날짜만 들고 태어났다. 공문을 열면
   수신도 본문도 아래 표도 없는 빈 종이가 나왔고, 쓰는 사람이 무엇을
   채워야 하는지 알 수가 없었다.

   옛 erp.html 의 newDocBody / newExpenseBody / newApplyBody 를 그대로
   옮긴다. 공문 서식의 인사말 세 줄은 지금까지 종이로 나간 공문에
   그대로 찍혀 있던 문장이라 한 글자도 고치지 않았다. */

import { applySchema } from './apply'
import { nextDocNo, type Doc } from './doc'
import { today } from '../format'

export interface OfficialForm {
  /** 제목 겸 제목칸 기본값 */
  t: string
  /** 본문 문단 */
  p: string[]
  /** 아래 표(ov)의 왼쪽 칸 이름들 */
  k: string[]
}

export const OFFICIAL_FORMS: Record<string, OfficialForm> = {
  rent: {
    t: '장소 대관 요청의 건',
    p: [
      '귀 교회와 당회 위에 하나님의 은혜와 평강이 충만하시기를 기원합니다.',
      '저희 마이티블레싱은 아래와 같이 행사를 준비하고 있습니다.',
      '이에 아래와 같이 행사를 개최하고자 하오니, 귀 교회의 귀한 공간을 사용할 수 있도록 허락하여 주시기를 정중히 요청드립니다.',
    ],
    k: ['행사명', '행사목적', '일시', '주관', '주최/협력', '세부장소', '참석인원', '기타(요청)사항'],
  },
  propose: {
    t: '행사 제안의 건',
    p: [
      '귀 기관의 무궁한 발전을 기원합니다.',
      '저희 마이티블레싱은 예배 기획·운영과 공연 제작을 맡아온 단체입니다.',
      '이에 아래와 같이 행사를 제안드리오니, 검토하여 주시기를 정중히 요청드립니다.',
    ],
    k: ['행사명', '제안 배경', '일시(안)', '장소', '주관', '참여 규모', '제안 내용', '소요 예산'],
  },
  notice: {
    t: '행사 협조 요청의 건',
    p: [
      '귀 기관의 무궁한 발전을 기원합니다.',
      '저희 마이티블레싱은 아래와 같이 행사를 준비하고 있습니다.',
      '이에 원활한 진행을 위하여 아래와 같이 협조를 요청드리오니, 살펴주시기를 바랍니다.',
    ],
    k: ['행사명', '행사목적', '일시', '장소', '주관', '협조 요청 사항', '담당자', '기타사항'],
  },
  blank: { t: '', p: [''], k: [] },
}

export const OFFICIAL_FORM_LABEL: Record<string, string> = {
  rent: '장소 대관 요청',
  propose: '행사 제안',
  notice: '행사 협조 요청',
  blank: '기타 (직접 작성)',
}

export interface OrgConf {
  addr?: string
  tel1?: string
  tel2?: string
  email?: string
}

/** 올리는 사람이 1차 결재자다. 자기가 쓴 걸 자기가 확인하고 넘기는 게
 *  실제 순서이고, 매번 첫 줄에 자기 이름을 찾아 넣는 건 군더더기다.
 *  필요 없으면 지울 수 있다. */
export function firstStep(uid: string): Doc['steps'] {
  return uid ? [{ uid, state: 'pending' as const, at: '', memo: '' }] : []
}

function base(uid: string) {
  return {
    status: 'draft' as const,
    drafter: uid,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

export function newOfficialBody(
  form: string,
  all: Doc[],
  uid: string,
  org: OrgConf = {},
): Omit<Doc, 'id'> {
  const f = OFFICIAL_FORMS[form] ?? OFFICIAL_FORMS.rent
  return {
    type: 'official',
    form: form || 'rent',
    scope: 'out',
    title: f.t || '(제목을 입력하세요)',
    no: nextDocNo(all, 'official'),
    date: today(),
    to: '',
    cc: '',
    subject: f.t || '',
    paras: f.p.slice(),
    ov: f.k.map((k) => ({ k, v: '' })),
    att: [],
    signer: '마이티블레싱대표',
    seal: true,
    /* 연락처는 코드에 안 박는다 — 저장소가 공개다. 시스템 설정에
       한 번 넣어 두면 새 공문마다 거기서 따라온다. */
    addr: String(org.addr ?? ''),
    tel1: String(org.tel1 ?? ''),
    tel2: String(org.tel2 ?? ''),
    email: String(org.email ?? 'contact@mightyblessing.com'),
    steps: firstStep(uid),
    ...base(uid),
  }
}

/** 돈이 나가는 문서는 회계가 한 번 보는 게 기본이다. 매번 손으로 넣게
 *  하면 바쁜 날에 빠지고, 빠진 줄도 모른 채 결재가 끝난다.
 *  회계 역할이 없거나 내가 회계면 나 혼자다. 필요 없으면 지울 수 있다. */
export function expenseSteps(uid: string, accountingUid?: string): Doc['steps'] {
  const L = firstStep(uid) ?? []
  if (accountingUid && accountingUid !== uid) {
    L.push({ uid: accountingUid, role: 'coop', state: 'pending', at: '', memo: '' })
  }
  return L
}

export function newExpenseBody(
  all: Doc[],
  uid: string,
  accountingUid?: string,
): Omit<Doc, 'id'> {
  return {
    type: 'expense',
    title: '지출결의서',
    no: nextDocNo(all, 'expense'),
    date: today(),
    eventId: '',
    account: '기타',
    method: 'bank',
    payee: '',
    payeeBank: '',
    payeeAcct: '',
    dueDate: '',
    note: '',
    items: [{ name: '', qty: 1, price: 0, note: '' }],
    pay: { state: 'pending', at: '', by: '', memo: '' },
    steps: expenseSteps(uid, accountingUid),
    ...base(uid),
  }
}

export function newApplyBody(kind: string, all: Doc[], uid: string, title: string): Omit<Doc, 'id'> {
  const body: Record<string, unknown> = {
    type: kind,
    title,
    no: nextDocNo(all, kind),
    date: today(),
    steps: firstStep(uid),
    ...base(uid),
  }
  for (const f of applySchema(kind)?.f ?? []) body[f.k] = ''
  if (kind === 'trip') {
    body.from = today()
    body.to = today()
  }
  return body as Omit<Doc, 'id'>
}

/** 양식 고르개에서 고른 것 하나로 속을 만든다. */
export function newDocBody(
  kind: string,
  opts: { all: Doc[]; uid: string; title: string; org?: OrgConf; accountingUid?: string },
): Omit<Doc, 'id'> {
  if (kind === 'official') return newOfficialBody('rent', opts.all, opts.uid, opts.org)
  if (kind === 'expense') return newExpenseBody(opts.all, opts.uid, opts.accountingUid)
  return newApplyBody(kind, opts.all, opts.uid, opts.title)
}
