/* ─── 슬랙으로 알리기 : 설정과 글 짓기 ───
   슬랙은 알림과 협업만 맡는다. 공식 기록은 ERP 에 남는다.
   그래서 보내는 건 「무슨 일이 있었고 어디로 가면 되는지」면 된다.

   옛 erp.html 에서 글자 그대로 옮겼다. 글 모양이 바뀌면 같은 채널에
   두 가지 모양이 섞여 흐른다 — 둘 중 어느 쪽이 새 것인지 알 수 없다.

   보내는 일(네트워크)은 send.ts 에 있다. 여기는 전부 셈만 한다. */

export type SlackKind =
  | 'ask'
  | 'ok'
  | 'no'
  | 'edit'
  | 'due'
  | 'paid'
  | 'settled'
  | 'test'

/** 설정 화면에서 켜고 끄는 항목. test 는 없다 — 시험은 사람이 직접 누른다. */
export const SLACK_EV: [SlackKind, string][] = [
  ['ask', '결재 요청'],
  ['ok', '결재 승인'],
  ['no', '결재 반려'],
  ['edit', '결재 중 수정'],
  ['due', '지급 예정일'],
  ['paid', '지급 완료'],
  ['settled', '정산 완료'],
]

export const SLACK_FACE: Record<SlackKind, { e: string; t: string }> = {
  ask: { e: ':inbox_tray:', t: '결재 요청' },
  ok: { e: ':white_check_mark:', t: '최종 승인' },
  no: { e: ':no_entry:', t: '반려' },
  due: { e: ':calendar:', t: '지급 예정' },
  paid: { e: ':moneybag:', t: '지급 완료' },
  settled: { e: ':ledger:', t: '정산 완료' },
  edit: { e: ':pencil2:', t: '결재 중 수정' },
  test: { e: ':satellite_antenna:', t: '연결 시험' },
}

export interface SlackConf {
  /** 들어오는 웹후크 주소. 이걸 아는 사람은 그 채널에 글을 쓸 수 있다. */
  hook?: string
  /** 돈 알림만 따로 받을 주소. 비면 위 채널로 같이 간다. */
  hook2?: string
  /** 슬랙에서 지출을 올릴 수 있는 채널 */
  cmdCh?: string
  /** 알림 링크에 쓸 ERP 주소 */
  base?: string
  on?: Partial<Record<SlackKind, boolean>>
}

/** 돈 이야기인가. 돈·결재를 다른 채널로 보내고 싶을 수 있다. */
export function isMoney(kind: SlackKind): boolean {
  return kind === 'due' || kind === 'paid' || kind === 'settled'
}

/** 두 번째 주소가 있으면 돈 알림은 그쪽으로. */
export function slackHook(sl: SlackConf, kind: SlackKind): string {
  return (isMoney(kind) && sl.hook2 ? sl.hook2 : sl.hook) || ''
}

/** 끄지 않았으면 켜진 것으로 본다. 설정을 한 번도 안 만진 기관에서
 *  아무 알림도 안 가면, 안 가는 줄도 모른다. */
export function slackOn(sl: SlackConf, kind: SlackKind): boolean {
  return sl.on?.[kind] !== false
}

/** 알림 링크에 쓸 주소. 비워 뒀으면 지금 열어둔 주소.
 *  주소가 둘 이상이면 로그인이 주소마다 따로 잡혀서, 알림을 눌러
 *  들어간 사람이 처음 보는 사람이 된다. */
export function appBase(sl: SlackConf, here: string): string {
  const b = String(sl.base ?? '').trim()
  if (b) return b.replace(/\/+$/, '') + '/'
  return here
}

export function appLink(sl: SlackConf, here: string, path: string): string {
  return appBase(sl, here) + String(path ?? '').replace(/^\/+/, '')
}

export function ymdKo(d: unknown): string {
  const m = String(d ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${+m[2]}월 ${+m[3]}일` : String(d ?? '')
}

export interface Say {
  what?: string
  sub?: string
  rows?: [string, unknown][]
  link?: string
  cta?: string
  foot?: string
  /** 당사자에게 쪽지로 보낼 때의 메일 주소 */
  to?: string
}

/** 슬랙에 보낼 글 한 덩이. */
export function sayText(kind: SlackKind, o: Say, base: string): string {
  const f = SLACK_FACE[kind] ?? { e: ':bell:', t: '알림' }
  const L: string[] = [f.e + ' ' + f.t + (o.what ? ' — ' + o.what : '')]
  if (o.sub) L.push(o.sub)
  for (const [k, v] of o.rows ?? []) {
    if (v == null || v === '') continue
    L.push('*' + k + '*')
    L.push(String(v))
  }
  /* 링크 라벨 안에 :이모지: 를 넣으면 슬랙이 링크 밖으로 밀어낸다.
     이모지는 라벨 앞에 따로 둔다. */
  if (o.link) L.push(':arrow_upper_right: <' + o.link + '|' + (o.cta || 'ERP에서 열기') + '>')
  if (o.foot) L.push(o.foot)
  const host = base.replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  L.push(':large_purple_circle: *마이티블레싱 ERP* · <' + base + '|' + host + '>')
  return L.join('\n')
}
