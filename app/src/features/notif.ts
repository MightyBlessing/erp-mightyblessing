/* ─── 앱 안 알림 ───
   슬랙으로도 보내지만, 슬랙을 안 쓰는 사람도 있고 채널을 나간
   사람도 있다. 「나한테 온 것」은 앱 안에도 남아 있어야 한다.

   notifs collection 한 줄이 알림 하나다. to 는 받을 사람들의 uid 거나,
   모두에게 보내는 '*' 다. 읽은 시각은 profiles/<uid> 에 들어 있어서
   기계를 바꿔도 따라온다. */

export interface NotifGo {
  v: string
  uid?: string
}

export interface NotifRow {
  id: string
  to: string[] | '*'
  text: string
  doc?: string
  by: string
  at: string
  go?: NotifGo
}

export interface Profile {
  avatar?: string
  notifReadAt?: string
  joinedAt?: string
  updatedAt?: string
}

export function newNotifId(): string {
  return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

/** 보낼 사람 추리기. 나 자신은 뺀다 — 내가 한 일을 나한테 알릴 일은 없다.
 *  같은 사람이 결재선에 두 번 들어갈 수 있어서 중복도 없앤다. */
export function recipients(to: string[] | '*', me: string): string[] | '*' | null {
  if (to === '*') return '*'
  const out: string[] = []
  for (const u of to) {
    if (!u || u === me || out.includes(u)) continue
    out.push(u)
  }
  return out.length ? out : null
}

/** 나한테 온 알림만, 최근 것부터. */
export function notifsFor(rows: NotifRow[], me: string): NotifRow[] {
  if (!me) return []
  return rows
    .filter((n) => {
      /* 내가 만든 알림은 나한테 안 온다 */
      if (n.by === me) return false
      return n.to === '*' || (Array.isArray(n.to) && n.to.includes(me))
    })
    .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
    .slice(0, 60)
}

export function unreadCount(rows: NotifRow[], me: string, readAt: string): number {
  return notifsFor(rows, me).filter((n) => String(n.at ?? '') > readAt).length
}

/** 90일이 지난 알림. 아무도 안 치우면 영원히 쌓인다. */
export function staleNotifs(rows: NotifRow[], now = Date.now()): string[] {
  const cut = new Date(now - 90 * 86400000).toISOString()
  return rows.filter((n) => String(n.at ?? '') < cut).map((n) => n.id)
}

/** 「3분 전」 「어제」. 정확한 시각은 알림 목록에서 쓸모가 없다. */
export function shortTime(at: unknown): string {
  const t = Date.parse(String(at ?? ''))
  if (Number.isNaN(t)) return ''
  const m = Math.floor((Date.now() - t) / 60000)
  if (m < 1) return '방금'
  if (m < 60) return m + '분 전'
  const h = Math.floor(m / 60)
  if (h < 24) return h + '시간 전'
  const dd = Math.floor(h / 24)
  if (dd === 1) return '어제'
  if (dd < 7) return dd + '일 전'
  /* toISOString() 을 그냥 자르면 UTC 라, 한국에서 새벽 0~9 시에
     온 알림이 하루 전으로 보인다 — format.ts 의 ymd 가 경고하는
     바로 그 함정이다. 이 컴퓨터 시간으로 끊는다. */
  const d = new Date(t)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
