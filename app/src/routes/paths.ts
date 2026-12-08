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
  'spend',
  'book',
  'evpl',
  'adv',
  'budget',
  'banks',
] as const
export type AcctTab = (typeof acctTabs)[number]

export const reportTabs = ['pl', 'wh'] as const
export type ReportTab = (typeof reportTabs)[number]

export const confTabs = ['org', 'slack', 'forms', 'seal'] as const
export type ConfTab = (typeof confTabs)[number]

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
    tab: AcctTab = 'spend',
    q?: { month?: string; bank?: string; biz?: string; q?: string; ev?: string },
  ) => `/acct/${tab}${qs(q)}`,

  report: (tab: ReportTab = 'pl', q?: { month?: string; year?: string }) =>
    `/report/${tab}${qs(q)}`,

  roles: () => '/roles',
  conf: (tab: ConfTab = 'org') => `/conf/${tab}`,
} as const

/** 로그인하러 보내면서 원래 가려던 곳을 들고 간다.
 *  로그인이 끝나면 이 주소로 돌려보낸다. */
export function loginWithNext(next: string): string {
  return `/login${qs({ next })}`
}
