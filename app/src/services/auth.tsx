import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Session } from '@supabase/supabase-js'
import { sb, isConfigured } from './supabase'
import { isDemo, DEMO_UID, demoMembers } from './demo'
import type { Member } from '../types/db'

interface Auth {
  ready: boolean
  session: Session | null
  me: Member | null
  isAdmin: boolean
  isAcct: boolean
  signOut: () => Promise<void>
}

const Ctx = createContext<Auth>({
  ready: false,
  session: null,
  me: null,
  isAdmin: false,
  isAcct: false,
  signOut: async () => {},
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!isConfigured || isDemo)
  const [session, setSession] = useState<Session | null>(null)
  const [me, setMe] = useState<Member | null>(null)

  useEffect(() => {
    if (isDemo || !sb) return
    let alive = true

    void sb.auth.getSession().then(({ data }) => {
      if (!alive) return
      setSession(data.session)
      setReady(true)
    })

    const { data } = sb.auth.onAuthStateChange((_ev, s) => {
      setSession(s)
      setReady(true)
    })
    return () => {
      alive = false
      data.subscription.unsubscribe()
    }
  }, [])

  /* 이름과 권한은 members 테이블에서 읽는다. docs 가 아니라
     별도 테이블이고, RLS 가 자기 줄만 보게 막고 있다. */
  useEffect(() => {
    if (isDemo) return
    const uid = session?.user.id
    if (!sb || !uid) {
      setMe(null)
      return
    }
    let alive = true
    void sb
      .from('members')
      .select('uid,name,email,role')
      .eq('uid', uid)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive) return
        setMe(
          (data as Member | null) ?? {
            uid,
            email: session?.user.email ?? undefined,
          },
        )
      })
    return () => {
      alive = false
    }
  }, [session])

  const demoSession = isDemo
    ? ({ user: { id: DEMO_UID, email: 'ceo@example.com' } } as unknown as Session)
    : null
  const demoMe = isDemo ? (demoMembers[0] as Member) : null

  const value = useMemo<Auth>(
    () => ({
      ready: isDemo ? true : ready,
      session: isDemo ? demoSession : session,
      me: isDemo ? demoMe : me,
      isAdmin: isDemo ? true : me?.role === 'admin',
      // 대표도 회계 화면은 들어갈 수 있어야 한다.
      isAcct: isDemo ? true : me?.role === 'acct' || me?.role === 'admin',
      signOut: async () => {
        await sb?.auth.signOut()
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, session, me],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): Auth {
  return useContext(Ctx)
}
