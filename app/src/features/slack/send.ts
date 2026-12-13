/* ─── 보내는 길 두 가지 ───
   옛 길: 브라우저가 웹후크로 바로 쏜다. 그러려면 웹후크 주소가
          config/slack 에 있어야 하고, 그 문서는 로그인한 사람이면
          누구나 읽는다. 주소만 있으면 누구든 우리 슬랙에 글을 쓴다.
          게다가 no-cors 라 성공했는지도 알 수 없다.
   새 길: Edge Function 을 거친다. 주소는 서버에만 있고, 로그인한
          사람인지 확인한 뒤 보낸다. 성공·실패도 돌려준다.

   함수가 없거나 거절하면 옛 길로 떨어진다 — 알림이 아예 끊기는 것보다
   낫다. 옛 erp.html 과 같은 순서다. */

import { sb } from '../../services/supabase'
import {
  appBase,
  sayText,
  slackCh,
  slackHook,
  slackOn,
  type Say,
  type SlackConf,
  type SlackKind,
  type SlackTopic,
} from './conf'

export function fnUrl(): string {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  return url ? String(url).replace(/\/+$/, '') + '/functions/v1/erp-slack' : ''
}

async function token(): Promise<string> {
  if (!sb) return ''
  try {
    const { data } = await sb.auth.getSession()
    return data.session?.access_token ?? ''
  } catch {
    return ''
  }
}

/** 웹후크로 바로. no-cors 라 보냈는지만 알 수 있고 결과는 모른다. */
async function hookPost(text: string, hook: string): Promise<boolean> {
  if (!hook) return false
  try {
    await fetch(hook, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    return true
  } catch {
    return false
  }
}

async function post(
  text: string,
  ch: string,
  hook: string,
  to?: string,
): Promise<boolean> {
  const url = fnUrl()
  if (!url) return hookPost(text, hook)
  const tok = await token()
  if (!tok) return hookPost(text, hook)
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
      /* money 는 옛 함수를 위해 같이 보낸다. 함수를 아직 안 올린
         동안에도 돈 알림이 돈 채널로 가야 한다. */
      body: JSON.stringify({
        action: 'notify',
        text,
        ch,
        money: ch === 'money',
        to: to || '',
      }),
    })
    const j = (await r.json().catch(() => ({ ok: r.ok }))) as { ok?: boolean }
    return j?.ok ? true : hookPost(text, hook)
  } catch {
    return hookPost(text, hook)
  }
}

/** 지금 열어둔 주소. 설정에 적어 둔 게 없을 때 쓴다. */
export function here(): string {
  try {
    return location.origin + '/'
  } catch {
    return ''
  }
}

/** 한 건 알린다. 꺼 뒀거나 보낼 데가 없으면 조용히 false.
 *  알림 하나 못 보냈다고 결재가 안 되면 안 된다 — 절대 던지지 않는다. */
export async function slackSay(
  sl: SlackConf,
  kind: SlackKind,
  o: Say,
  opts: { hook?: string; topic?: SlackTopic } = {},
): Promise<boolean> {
  try {
    const hook = opts.hook || slackHook(sl, kind, opts.topic)
    if (!hook && !fnUrl()) return false
    if (!slackOn(sl, kind)) return false
    const text = sayText(kind, o, appBase(sl, here()))
    /* 주소를 손으로 넣어 시험하는 중이면 그 주소로 바로 쏜다.
       아직 저장도 안 된 주소라 함수는 모른다. */
    if (opts.hook) return hookPost(text, opts.hook)
    return post(text, slackCh(kind, opts.topic), hook, o.to)
  } catch {
    return false
  }
}

export interface SlackChannel {
  id: string
  name: string
}

/** 채널 이름을 손으로 받아 적게 하면 오타가 난다. 오타는 조용히 안 걸린다
 *  — 「행사 없음」으로 들어와 버린다. 한 번 불러다 고르게 한다. */
export async function loadChannels(): Promise<{ rows: SlackChannel[]; error: string }> {
  const url = fnUrl()
  if (!url) return { rows: [], error: '' }
  const tok = await token()
  if (!tok) return { rows: [], error: '' }
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
      body: JSON.stringify({ action: 'channels' }),
    })
    const j = (await r.json()) as { ok?: boolean; rows?: SlackChannel[]; error?: string }
    if (j?.ok && j.rows) return { rows: j.rows, error: '' }
    return { rows: [], error: j?.error || '채널을 못 불러왔습니다' }
  } catch {
    return { rows: [], error: '채널을 못 불러왔습니다' }
  }
}
