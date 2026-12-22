/* 주소를 만드는 곳은 여기 하나다.
   화면 여기저기서 '/settle/' + id 식으로 이어 붙이기 시작하면
   주소 모양이 금방 제각각이 되고, 나중에 바꿀 때 전부 찾아다녀야 한다. */

export const docTabs = [
  'new',
  'mine',
  'todo',
  'progress',
  'approved',
  'rejected',
  'all',
] as const
export type DocTab = (typeof docTabs)[number]

export const acctTabs = [
  'pay',
  'payroll',
  'spend',
  'book',
  'evpl',
  'adv',
  'budget',
  'banks',
  'import',
] as const
export type AcctTab = (typeof acctTabs)[number]

export const reportTabs = ['total', 'detail', 'pl', 'wh', 'tax'] as const
export type ReportTab = (typeof reportTabs)[number]

export const confTabs = ['org', 'slack', 'forms', 'seal'] as const
export type ConfTab = (typeof confTabs)[number]

/* 역할만 있던 자리에 명부가 붙었다. 사람을 다루는 화면 둘이
   서로 다른 메뉴에 떨어져 있으면, 「계정이 안 이어졌다」를 본 사람이
   어디로 가야 하는지 알 수가 없다. */
export const roleTabs = ['roles', 'people'] as const
export type RoleTab = (typeof roleTabs)[number]

/* ── 탭 이름 ──
   왼쪽 메뉴와 화면이 같은 이름을 써야 한다. 예전에는 화면마다
   따로 적어 둬서, 왼쪽에 하위 메뉴를 붙이려면 이름을 또 한 벌
   베껴야 했다. 두 벌이 되면 한쪽만 고치는 날이 온다. */
export const docTabLabel: Record<DocTab, string> = {
  new: '문서 작성',
  mine: '내 문서',
  todo: '결재할 문서',
  progress: '진행 중',
  approved: '승인 완료',
  rejected: '반려',
  all: '전체',
}

export const acctTabLabel: Record<AcctTab, string> = {
  pay: '지급',
  payroll: '월급',
  spend: '지출 현황',
  book: '장부',
  evpl: '행사별',
  adv: '대신결제',
  budget: '예산',
  banks: '통장',
  import: '가져오기',
}

export const reportTabLabel: Record<ReportTab, string> = {
  total: '총괄',
  detail: '사용내역',
  pl: '손익',
  wh: '원천세 · 지급명세서',
  tax: '세무 자료',
}

export const roleTabLabel: Record<RoleTab, string> = {
  roles: '역할',
  people: '명부',
}

export const confTabLabel: Record<ConfTab, string> = {
  org: '기관 정보',
  slack: '슬랙 알림',
  forms: '분류',
  seal: '직인 · 테마',
}

/* 옛 ERP 로 보내는 길은 여기 없다. 화면을 다 옮긴 뒤로는 새 앱에서
   /old/ 로 보낼 일이 없고, 길을 남겨 두면 「아직 안 옮겼나」로 읽힌다.
   /old/ 쪽에는 「여기는 예전 ERP 입니다」 한 줄이 떠 있다 (erp.html). */

function qs(params?: Record<string, string | number | undefined | null>): string {
  if (!params) return ''
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue
    sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? '?' + s : ''
}

export const paths = {
  dash: () => '/',
  login: () => '/login',

  docs: (tab: DocTab = 'mine', q?: { q?: string; kind?: string }) =>
    `/docs/${tab}${qs(q)}`,
  doc: (id: string) => `/docs/d/${id}`,
  docEdit: (id: string) => `/docs/d/${id}/edit`,

  settles: (q?: { q?: string; status?: string; month?: string }) =>
    `/settle${qs(q)}`,
  settle: (id: string) => `/settle/${id}`,

  acct: (
    tab: AcctTab = 'pay',
    q?: {
      month?: string
      ym?: string
      bank?: string
      biz?: string
      q?: string
      ev?: string
      pay?: string
      by?: string
    },
  ) => `/acct/${tab}${qs(q)}`,

  report: (
    tab: ReportTab = 'total',
    q?: {
      month?: string | number
      year?: string
      /* 사용내역 탭이 쓰는 것들. 총괄에서 사업·행사를 눌러 들어온다. */
      biz?: string
      item?: string
      q?: string
      /* 세무 자료 탭이 쓰는 기간 (h1 · h2 · year) */
      term?: string
    },
  ) => `/report/${tab}${qs(q)}`,

  roles: () => '/roles',
  people: () => '/roles/people',
  roleTab: (t: RoleTab = 'roles') => (t === 'roles' ? '/roles' : '/roles/people'),
  conf: (tab: ConfTab = 'org') => `/conf/${tab}`,
} as const

/** 로그인하러 보내면서 원래 가려던 곳을 들고 간다.
 *  로그인이 끝나면 이 주소로 돌려보낸다. */
export function loginWithNext(next: string): string {
  return `/login${qs({ next })}`
}
