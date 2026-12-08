import { useEffect, useState } from 'react'
import { Navigate, NavLink, useParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useDoc } from '../hooks/useCollection'
import { put } from '../services/docs'
import { confTabs, paths, type ConfTab } from '../routes/paths'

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
        href="https://erp-mightyblessing.vercel.app/#conf"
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
        href="https://erp-mightyblessing.vercel.app/#conf"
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

      <section className="card">
        <h2>직인</h2>
        <div className="note n-info" style={{ fontSize: 12.5 }}>
          직인은 저장소에 넣지 않습니다. 직인을 올리고 공문에 찍는 화면은
          아직 안 넘어왔습니다 — 그동안은 기존 ERP에서 해주세요.
        </div>
        <a
          className="btn"
          style={{ marginTop: 10 }}
          href="https://erp-mightyblessing.vercel.app/#conf"
        >
          기존 ERP에서 열기
        </a>
      </section>
    </div>
  )
}
