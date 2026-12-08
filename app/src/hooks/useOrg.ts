import { useEffect, useState } from 'react'
import { sb } from '../services/supabase'
import { isDemo, demoMembers } from '../services/demo'
import { useCollection, useDoc } from './useCollection'
import type { Role } from '../features/settle/progress'
import type { Member, Person } from '../types/db'

/** uid → 역할. config/roles 문서 한 장에 들어 있다.
 *  명단에 없는 사람은 '팀원'이다 — 기본값이라 적어두지 않는다. */
export function useRoles(): Record<string, Role> {
  const doc = useDoc<{ map?: Record<string, Role> }>('config', 'roles')
  return doc?.map ?? {}
}

/** 로그인하는 사람들. docs 가 아니라 members 테이블이라 따로 읽는다. */
export function useMembers(): Record<string, Member> {
  const [map, setMap] = useState<Record<string, Member>>({})
  useEffect(() => {
    if (isDemo) {
      const out: Record<string, Member> = {}
      for (const m of demoMembers) out[m.uid] = m as Member
      setMap(out)
      return
    }
    if (!sb) return
    let alive = true
    void sb
      .from('members')
      .select('uid,name,email,role')
      .then(({ data }) => {
        if (!alive || !data) return
        const out: Record<string, Member> = {}
        for (const m of data as Member[]) out[m.uid] = m
        setMap(out)
      })
    return () => {
      alive = false
    }
  }, [])
  return map
}

/** 사례비 명부. 정산표의 이름칸이 여기서 온다. */
export function usePeople(): Record<string, Person & { uid?: string }> {
  const { byId } = useCollection<Person & { uid?: string }>('people')
  return Object.fromEntries(byId) as Record<string, Person & { uid?: string }>
}

/** uid 를 사람 이름으로. 못 찾으면 메일 앞부분, 그것도 없으면 빈 문자열. */
export function nameOfWith(members: Record<string, Member>, uid: string): string {
  const m = members[uid]
  if (!m) return ''
  return m.name || (m.email ? m.email.split('@')[0] : '')
}

/* ─── 로고와 직인 ───
   둘 다 config 에 그림 자체(dataUrl)로 들어 있다. 공문에 찍히는
   것이라 저장소에 올리지 않고 DB 에만 둔다 — 저장소는 공개다. */
export function useBrand(): { logo: string | null; seal: string | null } {
  const logo = useDoc<{ dataUrl?: string }>('config', 'logo')
  const seal = useDoc<{ dataUrl?: string }>('config', 'seal')
  return { logo: logo?.dataUrl || null, seal: seal?.dataUrl || null }
}
