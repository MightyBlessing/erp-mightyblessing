import { useEffect, useRef, useState } from 'react'
import { Navigate, NavLink, useParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useDoc } from '../hooks/useCollection'
import { useBrand } from '../hooks/useOrg'
import { put } from '../services/docs'
import { readImage, trimImage, trimWide } from '../features/img'
import { confTabs, oldErp, paths, type ConfTab } from '../routes/paths'

const LABEL: Record<ConfTab, string> = {
  org: '기관 정보',
  slack: '슬랙 알림',
  forms: '분류',
  seal: '직인 · 테마',
}

export function ConfPage() {
  const { tab } = useParams<{ tab: string }>()
  const ok = (confTabs as readonly string[]).includes(tab ?? '')
  const t = tab as ConfTab
  if (!ok) return <Navigate to={paths.conf()} replace />

  return (
    <div className="stack">
      <div className="tabs" style={{ margin: '0 0 14px' }}>
        {confTabs.map((k) => (
          <NavLink key={k} to={paths.conf(k)} aria-pressed={t === k ? 'true' : 'false'}>
            {LABEL[k]}
          </NavLink>
        ))}
      </div>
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

function SlackTab() {
  return (
    <section className="card">
      <h2>슬랙 알림</h2>
      <div className="note n-info" style={{ fontSize: 12.5 }}>
        슬랙 설정은 아직 안 넘어왔습니다. 그동안은 기존 ERP에서 해주세요.
        <br />
        알림 자체는 Supabase Edge Function 이 보내는 거라 어느 쪽 화면을
        쓰든 그대로 갑니다.
      </div>
      <a
        className="btn"
        style={{ marginTop: 10 }}
        href={oldErp("conf")}
      >
        기존 ERP에서 열기
      </a>
    </section>
  )
}

function FormsTab() {
  return (
    <section className="card">
      <h2>분류</h2>
      <div className="note n-info" style={{ fontSize: 12.5 }}>
        사업·결제수단 분류를 고치는 화면은 아직 안 넘어왔습니다. 지금은 기본
        분류를 씁니다.
      </div>
      <a
        className="btn"
        style={{ marginTop: 10 }}
        href={oldErp("conf")}
      >
        기존 ERP에서 열기
      </a>
    </section>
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
