import { useEffect, useRef, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useDoc } from '../hooks/useCollection'
import { useBrand } from '../hooks/useOrg'
import { put } from '../services/docs'
import { readImage, trimImage, trimWide } from '../features/img'
import { LISTS, parseList, useLists, type ListKey } from '../features/conf/lists'
import { SLACK_EV, appLink, type SlackConf } from '../features/slack/conf'
import { fnUrl, here, loadChannels, slackSay, type SlackChannel } from '../features/slack/send'
import { confTabs, paths, type ConfTab } from '../routes/paths'

export function ConfPage() {
  const { tab } = useParams<{ tab: string }>()
  const ok = (confTabs as readonly string[]).includes(tab ?? '')
  const t = tab as ConfTab
  if (!ok) return <Navigate to={paths.conf()} replace />

  return (
    <div className="stack">
      {t === 'org' ? <OrgTab /> : null}
      {t === 'slack' ? <SlackTab /> : null}
      {t === 'forms' ? <FormsTab /> : null}
      {t === 'seal' ? <SealTab /> : null}
    </div>
  )
}

interface Org {
  name?: string
  addr?: string
  tel1?: string
  tel2?: string
  email?: string
  ceo?: string
}

function OrgTab() {
  const { me } = useAuth()
  const org = useDoc<Org>('config', 'org')
  const [d, setD] = useState<Org | null>(null)
  const [saved, setSaved] = useState(false)
  const isAdmin = me?.role === 'admin'

  useEffect(() => {
    if (org && !d) setD(org)
  }, [org, d])

  const cur = d ?? org ?? {}

  return (
    <section className="card">
      <h2>기관 정보</h2>
      <p className="hint">
        새 공문을 만들 때 여기 적힌 주소와 연락처가 따라붙습니다. 연락처를
        코드에 박지 않는 이유는 저장소가 공개라서입니다.
      </p>
      {(
        [
          ['name', '기관 이름'],
          ['ceo', '대표자'],
          ['addr', '주소'],
          ['tel1', '전화'],
          ['tel2', '팩스'],
          ['email', '메일'],
        ] as [keyof Org, string][]
      ).map(([k, label]) => (
        <div className="field" key={k}>
          <label htmlFor={`org-${k}`}>{label}</label>
          <input
            id={`org-${k}`}
            value={cur[k] ?? ''}
            disabled={!isAdmin}
            onChange={(e) => setD({ ...cur, [k]: e.target.value })}
          />
        </div>
      ))}
      {isAdmin ? (
        <div className="actions" style={{ marginTop: 10 }}>
          <button
            className="btn primary"
            onClick={() => {
              void put('config', 'org', cur).then(() => {
                setSaved(true)
                setTimeout(() => setSaved(false), 2000)
              })
            }}
          >
            저장
          </button>
          {saved ? (
            <span style={{ color: 'var(--muted)', fontSize: 13 }}>저장했습니다</span>
          ) : null}
        </div>
      ) : (
        <div className="note n-info" style={{ fontSize: 12.5 }}>
          관리자만 고칠 수 있습니다.
        </div>
      )}
    </section>
  )
}

/* config/slack 한 장에 다 들어 있다. 옛 erp.html 과 같은 계약이라
   어느 쪽에서 고쳐도 같이 보인다. */
function SlackTab() {
  const { isAdmin, me } = useAuth()
  const saved = useDoc<SlackConf>('config', 'slack')
  const [d, setD] = useState<SlackConf | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [chs, setChs] = useState<SlackChannel[]>([])

  const sl: SlackConf = d ?? saved ?? {}
  const set = (part: Partial<SlackConf>) => setD({ ...sl, ...part })

  useEffect(() => {
    void loadChannels().then((r) => setChs(r.rows))
  }, [])

  function say(m: string) {
    setMsg(m)
    setErr('')
    setTimeout(() => setMsg(''), 2500)
  }

  async function save() {
    setBusy(true)
    setErr('')
    try {
      await put('config', 'slack', {
        ...sl,
        updatedAt: new Date().toISOString(),
        by: me?.uid ?? '',
      })
      setD(null)
      say('저장했습니다')
    } catch (e) {
      setErr('저장 실패 — 관리자 권한이 있는지 확인해 주세요 (' +
        (e instanceof Error ? e.message : '') + ')')
    } finally {
      setBusy(false)
    }
  }

  /* 아직 저장 안 하고 눌러보는 사람이 많다. 화면에 적힌 주소로 바로 쏜다. */
  async function test() {
    const typed = (sl.hook ?? '').trim()
    if (!typed && !saved?.hook && !fnUrl()) {
      setErr('웹후크 주소를 먼저 넣어주세요')
      return
    }
    if (typed && !typed.startsWith('https://hooks.slack.com/')) {
      setErr('슬랙 웹후크 주소는 https://hooks.slack.com/ 으로 시작합니다')
      return
    }
    setBusy(true)
    setErr('')
    await slackSay(
      sl,
      'test',
      {
        sub: '이 글이 보이면 연결된 것입니다.',
        rows: [
          ['보내는 사람', me?.name || '—'],
          [
            '알릴 항목',
            SLACK_EV.filter(([k]) => sl.on?.[k] !== false)
              .map(([, t]) => t)
              .join(' · ') || '없음',
          ],
        ],
        link: appLink(sl, here(), ''),
        cta: 'ERP 열기',
      },
      /* 저장 안 된 주소는 함수가 모른다. 그 주소로 바로 쏜다. */
      { hook: typed && typed !== saved?.hook ? typed : undefined },
    )
    setBusy(false)
    say('보냈습니다. 슬랙 채널을 확인해 주세요')
  }

  return (
    <section className="card">
      <h2>슬랙 알림</h2>
      <p className="hint" style={{ margin: '0 0 12px' }}>
        소통과 진행은 슬랙에서 하고, <b>공식 기록만 여기 남깁니다.</b> ERP에서
        일이 생기면 슬랙으로 알리고, 알림에는 그 문서로 바로 가는 링크가
        붙습니다.
      </p>

      <div className="field">
        <label htmlFor="slHook">들어오는 웹후크 주소</label>
        <input
          id="slHook"
          type="url"
          value={sl.hook ?? ''}
          disabled={!isAdmin}
          placeholder="https://hooks.slack.com/services/..."
          onChange={(e) => set({ hook: e.target.value })}
        />
      </div>
      <p className="hint" style={{ margin: '-4px 0 14px' }}>
        슬랙 → 앱 → Incoming Webhooks 에서 채널을 고르고 받은 주소입니다.{' '}
        <b>이 주소를 아는 사람은 그 채널에 글을 쓸 수 있으니</b> 공개된 곳에
        두지 마세요.
      </p>

      <div className="field">
        <label htmlFor="slHook2">돈 알림만 따로 받을 주소 (선택)</label>
        <input
          id="slHook2"
          type="url"
          value={sl.hook2 ?? ''}
          disabled={!isAdmin}
          placeholder="비워두면 위 채널로 같이 갑니다"
          onChange={(e) => set({ hook2: e.target.value })}
        />
      </div>
      <p className="hint" style={{ margin: '-4px 0 14px' }}>
        여기를 채우면 <b>지급 예정 · 지급 완료 · 정산 완료</b>는 이 채널로
        갑니다. 결재는 위 채널로 갑니다. 돈 이야기를 따로 두고 싶을 때 쓰세요.
      </p>

      <div className="field">
        <label htmlFor="slHook3">전자결재 알림만 따로 받을 주소 (선택)</label>
        <input
          id="slHook3"
          type="url"
          value={sl.hook3 ?? ''}
          disabled={!isAdmin}
          placeholder="비워두면 맨 위 채널로 같이 갑니다"
          onChange={(e) => set({ hook3: e.target.value })}
        />
      </div>
      <p className="hint" style={{ margin: '-4px 0 14px' }}>
        여기를 채우면 <b>전자결재 문서</b>의 결재 요청·승인·반려·수정이 이
        채널로 갑니다. <b>행사 정산</b>은 맨 위 채널로 갑니다. 행사 소식과
        결재 차례가 한 채널에 섞여 흐르면 자기 차례를 지나치게 됩니다.
        <br />
        돈 알림(지급·정산 완료)은 위의 돈 채널이 먼저입니다.
      </p>

      <div className="field">
        <label htmlFor="slCmd">지출 올리는 채널</label>
        <input
          id="slCmd"
          list="slackchs"
          autoComplete="off"
          value={sl.cmdCh ?? ''}
          disabled={!isAdmin}
          placeholder="#erp-지출"
          onChange={(e) => set({ cmdCh: e.target.value })}
        />
        <datalist id="slackchs">
          {chs.map((c) => (
            <option key={c.id} value={'#' + c.name} />
          ))}
        </datalist>
        <p className="hint" style={{ margin: '6px 0 0' }}>
          <b>여기와 행사에 연결된 채널에서만</b> 슬랙으로 지출을 올릴 수
          있습니다. 봇을 아무 채널에 초대해도 그 채널에서는 장부에 못 씁니다.
          행사와 무관한 운영비는 이 채널에서 올리시면 됩니다.
        </p>
      </div>

      <div className="field">
        <label htmlFor="slBase">알림 링크에 쓸 ERP 주소</label>
        <input
          id="slBase"
          type="url"
          value={sl.base ?? ''}
          disabled={!isAdmin}
          placeholder={here()}
          onChange={(e) => set({ base: e.target.value })}
        />
      </div>
      <p className="hint" style={{ margin: '-4px 0 14px' }}>
        비워두면 <b>지금 열어둔 주소</b>를 씁니다. 주소가 둘 이상이면 로그인이
        주소마다 따로 잡혀서, 알림을 눌러 들어간 사람이 <b>처음 보는 사람</b>이
        됩니다. 쓰는 주소 하나를 여기 적어두세요.
      </p>

      <div className="field">
        <label>무엇을 알릴까요</label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 4 }}>
          {SLACK_EV.map(([k, label]) => (
            <label
              key={k}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 13.5,
                /* 「결재 중 수정」이 두 줄로 쪼개지면 다른 항목처럼 보인다. */
                whiteSpace: 'nowrap',
              }}
            >
              <input
                type="checkbox"
                checked={sl.on?.[k] !== false}
                disabled={!isAdmin}
                onChange={(e) => set({ on: { ...sl.on, [k]: e.target.checked } })}
              />
              {label}
            </label>
          ))}
        </div>
      </div>

      {isAdmin ? (
        <div className="actions">
          <button className="btn primary sm" disabled={busy} onClick={() => void save()}>
            저장
          </button>
          <button className="btn sm" disabled={busy} onClick={() => void test()}>
            {busy ? '보내는 중…' : '시험 삼아 한 번 보내기'}
          </button>
        </div>
      ) : (
        <div className="note n-info" style={{ fontSize: 12.5 }}>
          보기만 됩니다. 고치는 건 관리자만 할 수 있습니다.
        </div>
      )}
      {err ? (
        <div className="note n-bad" style={{ fontSize: 12.5 }}>
          {err}
        </div>
      ) : null}
      {msg ? (
        <div className="note n-info" style={{ fontSize: 12.5 }}>
          {msg}
        </div>
      ) : null}
    </section>
  )
}

/* 계정과목 · 사업 구분 · 지급 수단. 셋 다 config/lists 한 장이다. */
function FormsTab() {
  const { isAdmin } = useAuth()
  const lists = useLists()
  const [edit, setEdit] = useState<ListKey | ''>('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function save(k: ListKey, arr: string[]) {
    setBusy(true)
    setErr('')
    try {
      /* 고친 목록만 바꾸고 나머지는 그대로 둔다. 통째로 덮으면
         다른 목록이 기본값으로 돌아간다. */
      await put('config', 'lists', {
        ...lists.raw,
        [k]: arr,
        updatedAt: new Date().toISOString(),
      })
      setEdit('')
    } catch (e) {
      setErr('저장 실패 — 관리자 권한이 있는지 확인해 주세요 (' +
        (e instanceof Error ? e.message : '') + ')')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      {!isAdmin ? (
        <div className="note n-info" style={{ fontSize: 12.5, marginTop: 0 }}>
          보기만 됩니다. 고치는 건 관리자만 할 수 있습니다.
        </div>
      ) : null}
      {err ? (
        <div className="note n-bad" style={{ fontSize: 12.5, marginTop: 0 }}>
          {err}
        </div>
      ) : null}

      {LISTS.map((L) => {
        const cur = lists[L.k]
        const on = edit === L.k
        return (
          <section className="card" key={L.k}>
            <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {L.t}
              <span style={{ flex: 1 }} />
              {isAdmin && !on ? (
                <button
                  className="btn sm"
                  onClick={() => {
                    setEdit(L.k)
                    setText(cur.join('\n'))
                  }}
                >
                  고치기
                </button>
              ) : null}
            </h2>
            <p className="hint" style={{ margin: '0 0 12px' }}>
              {L.h}
            </p>
            {on ? (
              <>
                <div className="field">
                  <label htmlFor={'cf-' + L.k}>한 줄에 하나씩</label>
                  <textarea
                    id={'cf-' + L.k}
                    rows={Math.max(5, cur.length + 1)}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                  />
                </div>
                <div className="actions">
                  <button
                    className="btn primary sm"
                    disabled={busy}
                    onClick={() => void save(L.k, parseList(text))}
                  >
                    저장
                  </button>
                  <button className="btn sm" disabled={busy} onClick={() => setEdit('')}>
                    취소
                  </button>
                  <span style={{ flex: 1 }} />
                  <button className="btn sm" disabled={busy} onClick={() => setText(L.d.join('\n'))}>
                    기본값으로
                  </button>
                </div>
                <p className="hint" style={{ marginTop: 10 }}>
                  이미 쓰인 이름을 바꾸면 <b>예전 기록은 옛 이름 그대로 남습니다.</b>{' '}
                  장부가 둘로 갈리니, 바꾸기보다 더하는 쪽을 권합니다.
                </p>
              </>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {cur.map((x) => (
                  <span className="pill p-approved" key={x}>
                    {x}
                  </span>
                ))}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

function SealTab() {
  const [theme, setTheme] = useState(
    () => localStorage.getItem('mb-theme') ?? 'system',
  )

  useEffect(() => {
    const root = document.documentElement
    if (theme === 'system') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', theme)
    localStorage.setItem('mb-theme', theme)
  }, [theme])

  return (
    <div className="stack">
      <section className="card">
        <h2>화면 테마</h2>
        <div className="field">
          <label htmlFor="thm">밝기</label>
          <select id="thm" value={theme} onChange={(e) => setTheme(e.target.value)}>
            <option value="system">시스템을 따름</option>
            <option value="light">밝게</option>
            <option value="dark">어둡게</option>
          </select>
        </div>
      </section>

      <ImageCard
        id="logo"
        title="로고"
        hint="왼쪽 메뉴와 공문 머리에 들어갑니다. 흰 배경은 자동으로 빼냅니다."
        empty="등록된 로고가 없습니다"
        convert={(img) => trimWide(img, 560, 160)}
        notFound="로고를 찾지 못했습니다. 배경이 밝은 그림인지 확인해 주세요."
        wide
      />

      <ImageCard
        id="seal"
        title="직인"
        hint="최종 승인된 공문을 PDF로 내보낼 때 발신명의 옆에 찍힙니다. 배경이 투명한 PNG를 권장합니다. 가로세로 220px로 줄여서 보관합니다."
        empty="등록된 직인이 없습니다"
        convert={(img) => trimImage(img, 220)}
        notFound="직인을 찾지 못했습니다. 배경이 밝은 그림인지 확인해 주세요."
      />
    </div>
  )
}

/* 로고와 직인은 올리는 자리도 줄이는 방법도 거의 같다. 다른 건
   어떻게 줄이느냐 하나뿐이라 그것만 밖에서 받는다.

   그림 자체(dataUrl)를 config 문서에 담는다. 저장소가 공개라서
   직인 파일을 거기 둘 수 없고, 공문에 찍히려면 어느 기계에서 열어도
   따라와야 한다. */
function ImageCard({
  id,
  title,
  hint,
  empty,
  convert,
  notFound,
  wide,
}: {
  id: 'logo' | 'seal'
  title: string
  hint: string
  empty: string
  convert: (img: HTMLImageElement) => string | null
  notFound: string
  wide?: boolean
}) {
  const { isAdmin } = useAuth()
  const brand = useBrand()
  const cur = id === 'logo' ? brand.logo : brand.seal
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  function say(m: string) {
    setMsg(m)
    setErr('')
    setTimeout(() => setMsg(''), 2500)
  }

  async function save(dataUrl: string) {
    setBusy(true)
    try {
      await put('config', id, { dataUrl, updatedAt: new Date().toISOString() })
      say(dataUrl ? title + '을 등록했습니다' : title + '을 지웠습니다')
    } catch (e) {
      /* 거의 늘 권한이다. 「저장 실패」만 띄우면 무엇을 고쳐야 할지 모른다. */
      setErr(
        title + ' 저장 실패 — 관리자 권한이 있는지 확인해 주세요 (' +
          (e instanceof Error ? e.message : '') + ')',
      )
    } finally {
      setBusy(false)
    }
  }

  async function pick(f: File | undefined) {
    if (!f) return
    setErr('')
    try {
      const img = await readImage(f, 8)
      const out = convert(img)
      if (!out) {
        setErr(notFound)
        return
      }
      await save(out)
    } catch (e) {
      setErr(e instanceof Error ? e.message : '그림을 변환하지 못했습니다')
    } finally {
      /* 같은 파일을 다시 고를 수 있어야 한다 — 지웠다가 되돌릴 때 쓴다. */
      if (file.current) file.current.value = ''
    }
  }

  return (
    <section className="card">
      <h2>{title}</h2>
      <p className="hint" style={{ margin: '0 0 12px' }}>
        {hint}
      </p>
      <div className="sealbox">
        {cur ? (
          <img className={wide ? 'wide' : undefined} src={cur} alt={'등록된 ' + title} />
        ) : (
          <div className="empty" style={{ padding: '18px 20px', margin: 0 }}>
            {empty}
          </div>
        )}
        {isAdmin ? (
          <>
            <div>
              <input
                ref={file}
                type="file"
                accept="image/png,image/jpeg"
                disabled={busy}
                onChange={(e) => void pick(e.target.files?.[0])}
              />
            </div>
            {cur ? (
              <button
                className="btn danger sm"
                disabled={busy}
                onClick={() => void save('')}
              >
                {title} 지우기
              </button>
            ) : null}
          </>
        ) : null}
      </div>
      {err ? (
        <div className="note n-bad" style={{ fontSize: 12.5, marginTop: 10 }}>
          {err}
        </div>
      ) : null}
      {msg ? (
        <div className="note n-info" style={{ fontSize: 12.5, marginTop: 10 }}>
          {msg}
        </div>
      ) : null}
      {!isAdmin ? (
        <div className="note n-info" style={{ fontSize: 12.5, marginTop: 10 }}>
          관리자만 고칠 수 있습니다.
        </div>
      ) : null}
    </section>
  )
}
