import { Navigate, useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { useAuth } from '../services/auth'
import { loginWithNext } from './paths'

/** 로그인 안 한 사람을 로그인 화면으로 보내되,
 *  가려던 주소를 들고 간다. 로그인이 끝나면 거기로 돌려보낸다.
 *  (현영님 요청 7개 중 "로그인 이후 기존 접근하려던 페이지로 이동") */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { ready, session } = useAuth()
  const loc = useLocation()

  if (!ready) return <div className="boot">불러오는 중…</div>

  if (!session) {
    const next = loc.pathname + loc.search
    return <Navigate to={loginWithNext(next)} replace />
  }
  return <>{children}</>
}
