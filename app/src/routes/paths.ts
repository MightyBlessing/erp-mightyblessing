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

/* 옛 ERP 는 같은 주소의 /old/ 에 같이 올라가 있다 (DEPLOY.md).
   새 앱이 /  를 덮어썼으니 예전처럼 맨 주소로 보내면 자기 자신으로
   돌아온다. 한 군데서만 만들어 두고 전부 여기를 쓴다. */
export function oldErp(hash = ''): string {
  return '/old/' + (hash ? '#' + hash : '')
}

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
      bank?: string
      biz?: string
      q?: string
      ev?: string
      pay?: string
      by?: string
    },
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
