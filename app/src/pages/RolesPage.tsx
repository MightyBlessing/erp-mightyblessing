import { useState } from 'react'
import { useAuth } from '../services/auth'
import { useRoles, useMembers, nameOfWith } from '../hooks/useOrg'
import { put } from '../services/docs'
import type { Role } from '../features/settle/progress'

const ROLE_LABEL: Record<string, string> = {
  member: '팀원',
  accounting: '회계',
  ceo: '대표',
}

export function RolesPage() {
  const { me } = useAuth()
  const roles = useRoles()
  const members = useMembers()
  const [err, setErr] = useState('')

  const isAdmin = me?.role === 'admin'
  const list = Object.values(members).sort((a, b) =>
    (a.name ?? a.email ?? '').localeCompare(b.name ?? b.email ?? '', 'ko'),
  )

  async function setRole(uid: string, role: Role | 'member') {
    const next: Record<string, Role> = { ...roles }
    /* 팀원은 기본값이다. 명단에 남겨 둘 이유가 없다. */
    if (role === 'member') delete next[uid]
    else next[uid] = role
    try {
      await put('config', 'roles', { map: next })
      setErr('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
  }

  const accN = Object.values(roles).filter((r) => r === 'accounting').length
  const ceoN = Object.values(roles).filter((r) => r === 'ceo').length

  return (
    <div className="stack">
      <section className="card">
        <h2>역할</h2>
        <div style={{ color: 'var(--muted)', fontSize: 13 }}>
          회계 {accN}명 · 대표 {ceoN}명. 정산 결재선이 이 역할을 보고 돕니다.
        </div>
        {!isAdmin ? (
          <div className="note n-info" style={{ marginTop: 10, fontSize: 12.5 }}>
            역할은 관리자만 바꿀 수 있습니다.
          </div>
        ) : null}
        {!accN || !ceoN ? (
          <div className="note n-warn" style={{ marginTop: 10 }}>
            <b>
              {!accN && !ceoN
                ? '회계와 대표가 아직 없습니다.'
                : !accN
                  ? '회계가 아직 없습니다.'
                  : '대표가 아직 없습니다.'}
            </b>
            <br />
            역할이 비어 있으면 정산이 결재 단계에서 멈춥니다.
          </div>
        ) : null}
        {err ? <div className="note n-bad" style={{ marginTop: 10 }}>{err}</div> : null}
      </section>

      <section className="card">
        <h2>사람</h2>
        {!list.length ? (
          <div className="empty">
            <strong>아직 아무도 없습니다</strong>
            회사 메일로 로그인하면 여기 올라옵니다.
          </div>
        ) : (
          <div className="people">
            {list.map((m) => (
              <div className="person" key={m.uid}>
                <span className="nm">
                  {nameOfWith(members, m.uid) || '이름 없음'}
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>{m.email}</div>
                </span>
                <select
                  value={roles[m.uid] ?? 'member'}
                  disabled={!isAdmin}
                  onChange={(e) => void setRole(m.uid, e.target.value as Role)}
                >
                  {Object.entries(ROLE_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
