import { useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { sb, isConfigured } from '../services/supabase'
import { useAuth } from '../services/auth'
import logo from '../assets/logo.png'

export function LoginPage() {
  const [sp] = useSearchParams()
  const { ready, session } = useAuth()
  const [mail, setMail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  /* 가려던 주소. 없으면 대시보드.
     바깥 주소로 튕겨나가지 않도록 '/'로 시작하는 것만 받는다. */
  const raw = sp.get('next') ?? '/'
  const next = raw.startsWith('/') && !raw.startsWith('//') ? raw : '/'

  if (ready && session) return <Navigate to={next} replace />

  async function sendLink() {
    if (!sb) return
    setBusy(true)
    setErr('')
    const { error } = await sb.auth.signInWithOtp({
      email: mail.trim(),
      // 메일 링크로 돌아올 때도 가려던 자리를 들고 온다.
      options: { emailRedirectTo: location.origin + next },
    })
    setBusy(false)
    if (error) setErr(error.message)
    else setSent(true)
  }

  async function verify() {
    if (!sb) return
    setBusy(true)
    setErr('')
    const { error } = await sb.auth.verifyOtp({
      email: mail.trim(),
      token: code.trim(),
      type: 'email',
    })
    setBusy(false)
    if (error) setErr(error.message)
  }

  async function google() {
    if (!sb) return
    await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin + next },
    })
  }

  if (!isConfigured) {
    return (
      <div className="loginwrap">
        <div className="card">
          <div className="empty">
            <strong>설정이 없습니다</strong>
            VITE_SUPABASE_URL 과 VITE_SUPABASE_ANON_KEY 를 넣어주세요.
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="loginwrap">
      <div className="card logincard">
        <div className="logo">
          <img src={logo} alt="마이티블레싱" />
          <small>업무관리시스템</small>
        </div>

        {!sent ? (
          <>
            <label htmlFor="mail">회사 메일</label>
            <input
              id="mail"
              type="email"
              autoComplete="email"
              value={mail}
              onChange={(e) => setMail(e.target.value)}
              placeholder="name@mightyblessing.com"
            />
            <button
              className="btn primary"
              disabled={busy || !mail.trim()}
              onClick={() => void sendLink()}
            >
              {busy ? '보내는 중…' : '로그인 링크 받기'}
            </button>
            <button className="btn" onClick={() => void google()}>
              구글로 로그인
            </button>
          </>
        ) : (
          <>
            <div className="note n-info">
              <b>{mail}</b> 으로 링크를 보냈습니다.
              <br />
              메일의 링크를 누르시거나, 메일에 적힌 6자리 숫자를 넣어주세요.
            </div>
            <label htmlFor="code">인증 번호</label>
            <input
              id="code"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="123456"
            />
            <button
              className="btn primary"
              disabled={busy || code.trim().length < 6}
              onClick={() => void verify()}
            >
              {busy ? '확인 중…' : '들어가기'}
            </button>
            <button className="btn sm" onClick={() => setSent(false)}>
              메일 주소 다시 넣기
            </button>
          </>
        )}

        {err ? <div className="note n-bad">{err}</div> : null}
      </div>
    </div>
  )
}
