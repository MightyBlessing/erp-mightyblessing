import { describe, expect, it } from 'vitest'
import {
  appBase,
  appLink,
  sayText,
  slackCh,
  slackHook,
  slackOn,
  ymdKo,
  type SlackConf,
} from './conf'

const HERE = 'https://erp-mightyblessing.vercel.app/'

describe('어느 채널로 가나', () => {
  const sl: SlackConf = { hook: 'https://hooks.slack.com/a', hook2: 'https://hooks.slack.com/money' }

  it('결재는 기본 채널로', () => {
    expect(slackHook(sl, 'ask')).toBe('https://hooks.slack.com/a')
  })

  it('돈 이야기는 두 번째 채널로', () => {
    /* 지급 예정·지급 완료·정산 완료. 돈 이야기를 따로 두고 싶을 때 쓴다. */
    for (const k of ['due', 'paid', 'settled'] as const) {
      expect(slackHook(sl, k)).toBe('https://hooks.slack.com/money')
    }
  })

  it('전자결재는 세 번째 채널이 있으면 그쪽으로', () => {
    const s3: SlackConf = { ...sl, hook3: 'https://hooks.slack.com/doc' }
    expect(slackHook(s3, 'ask', 'doc')).toBe('https://hooks.slack.com/doc')
    /* 행사 정산은 같은 'ask' 라도 맨 위 채널이다 */
    expect(slackHook(s3, 'ask', 'settle')).toBe('https://hooks.slack.com/a')
  })

  it('돈이 먼저다 — 결재 채널이 돈 채널을 가로채지 않는다', () => {
    const s3: SlackConf = { ...sl, hook3: 'https://hooks.slack.com/doc' }
    expect(slackHook(s3, 'paid', 'doc')).toBe('https://hooks.slack.com/money')
  })

  it('세 번째 채널이 없으면 결재도 기본 채널로', () => {
    expect(slackHook(sl, 'ask', 'doc')).toBe('https://hooks.slack.com/a')
  })

  it('함수에 보낼 채널 이름', () => {
    expect(slackCh('ask', 'doc')).toBe('doc')
    expect(slackCh('ask', 'settle')).toBe('')
    expect(slackCh('paid', 'doc')).toBe('money')
  })

  it('두 번째 채널이 없으면 전부 기본 채널로', () => {
    expect(slackHook({ hook: 'https://hooks.slack.com/a' }, 'paid')).toBe(
      'https://hooks.slack.com/a',
    )
  })
})

describe('켜고 끄기', () => {
  it('한 번도 안 만졌으면 켜진 것으로 본다', () => {
    /* 기본을 꺼짐으로 두면, 설정을 안 만진 기관에서 아무 알림도 안 가고
       안 가는 줄도 모른다. */
    expect(slackOn({}, 'ask')).toBe(true)
  })

  it('끈 것만 안 간다', () => {
    const sl: SlackConf = { on: { paid: false } }
    expect(slackOn(sl, 'paid')).toBe(false)
    expect(slackOn(sl, 'ask')).toBe(true)
  })
})

describe('링크에 쓸 주소', () => {
  it('적어 뒀으면 그 주소, 끝의 빗금은 하나로', () => {
    expect(appBase({ base: 'https://erp.example.com///' }, HERE)).toBe(
      'https://erp.example.com/',
    )
  })

  it('비워 뒀으면 지금 열어둔 주소', () => {
    /* 주소가 둘 이상이면 로그인이 주소마다 따로 잡혀서, 알림을 눌러
       들어간 사람이 처음 보는 사람이 된다. */
    expect(appBase({}, HERE)).toBe(HERE)
    expect(appBase({ base: '   ' }, HERE)).toBe(HERE)
  })

  it('문서 주소를 만든다', () => {
    expect(appLink({ base: 'https://erp.example.com' }, HERE, 'docs/d/d1')).toBe(
      'https://erp.example.com/docs/d/d1',
    )
    expect(appLink({}, HERE, '/settle/ev1')).toBe(HERE + 'settle/ev1')
  })
})

describe('보낼 글', () => {
  it('머리줄에 무슨 일인지 적는다', () => {
    const t = sayText('ask', { what: '공연 협조 요청' }, HERE)
    expect(t.split('\n')[0]).toBe(':inbox_tray: 결재 요청 — 공연 협조 요청')
  })

  it('빈 칸은 안 적는다', () => {
    /* 「금액」만 쓰고 값이 비어 있으면 읽는 사람이 0원인지 모르는지 헷갈린다. */
    const t = sayText('ok', { rows: [['금액', ''], ['기안', '최대표'], ['날짜', null]] }, HERE)
    expect(t).not.toContain('금액')
    expect(t).not.toContain('날짜')
    expect(t).toContain('*기안*\n최대표')
  })

  it('이모지를 링크 라벨 밖에 둔다', () => {
    /* 라벨 안에 :이모지: 를 넣으면 슬랙이 링크 밖으로 밀어낸다. */
    const t = sayText('ask', { link: 'https://x/y', cta: '문서 열기' }, HERE)
    expect(t).toContain(':arrow_upper_right: <https://x/y|문서 열기>')
  })

  it('맨 아래에 어디서 온 알림인지 남긴다', () => {
    const t = sayText('paid', {}, HERE)
    expect(t.split('\n').pop()).toBe(
      ':large_purple_circle: *마이티블레싱 ERP* · <' +
        HERE +
        '|erp-mightyblessing.vercel.app>',
    )
  })
})

describe('날짜', () => {
  it('슬랙에는 월·일만 적는다', () => {
    expect(ymdKo('2026-12-05')).toBe('12월 5일')
  })

  it('모양이 다르면 그대로 둔다', () => {
    expect(ymdKo('아직 미정')).toBe('아직 미정')
    expect(ymdKo('')).toBe('')
  })
})
