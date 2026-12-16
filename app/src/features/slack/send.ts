import { readIntegrations } from '../../services/integrations'
import {
  appBase,
  sayText,
  slackCh,
  slackOn,
  type Say,
  type SlackConf,
  type SlackKind,
  type SlackTopic,
} from './conf'

export function fnUrl() { return '/api/slack' }

async function notify(text: string, ch: string, to?: string) {
  const response = await fetch(fnUrl(), { method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({action:'notify',text,ch,to}) })
  return response.ok && (await response.json()).ok === true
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
  opts: { topic?: SlackTopic } = {},
): Promise<boolean> {
  try {
    if (!slackOn(sl, kind) || !(await readIntegrations()).notifications) return false
    return await notify(sayText(kind,o,appBase(sl,here())),slackCh(kind, opts.topic),o.to)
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
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'channels' }),
    })
    const j = (await r.json()) as { ok?: boolean; rows?: SlackChannel[]; error?: string }
    if (j?.ok && j.rows) return { rows: j.rows, error: '' }
    return { rows: [], error: j?.error || '채널을 못 불러왔습니다' }
  } catch {
    return { rows: [], error: '채널을 못 불러왔습니다' }
  }
}
