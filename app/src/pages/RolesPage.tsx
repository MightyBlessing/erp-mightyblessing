import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { paths } from '../routes/paths'
import { linkCount, linkRows, type PersonFull } from '../features/people/link'
import { useAuth } from '../services/auth'
import { useRoles, useMembers, nameOfWith } from '../hooks/useOrg'
import { useCollection } from '../hooks/useCollection'
import { useMyProfile } from '../hooks/useNotif'
import { put } from '../services/docs'
import { fitSquare, readImage } from '../features/img'
import type { Profile } from '../features/notif'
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
  const { byId: profiles } = useCollection<Profile & { id: string }>('profiles')
  const { byId: peopleById } = useCollection<PersonFull>('people')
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

  /* 역할만 맞춰 놓고 명부가 안 이어져 있으면, 결재선은 멀쩡해 보이는데
     정산의 「팀원 확인」이 영영 안 찬다. 여기서 한 줄로 알려준다. */
  const unlinked = linkCount(
    linkRows(Object.fromEntries(peopleById) as Record<string, PersonFull>, members),
  ).unlinked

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
        {unlinked ? (
          <div className="note n-warn" style={{ marginTop: 10 }}>
            <b>명부의 {unlinked}명이 아직 ERP 계정과 안 이어져 있습니다.</b>
            <br />
            이분들은 정산의 「팀원 확인」을 누를 수 없어 과반 셈에서 빠집니다 —{' '}
            <Link to={paths.people()} style={{ textDecoration: 'underline' }}>
              명부에서 잇기
            </Link>
          </div>
        ) : null}
        {err ? <div className="note n-bad" style={{ marginTop: 10 }}>{err}</div> : null}
      </section>

      <MyPhoto />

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
                {profiles.get(m.uid)?.avatar ? (
                  <img src={profiles.get(m.uid)!.avatar} alt="" />
                ) : null}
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

/* ─── 내 프로필 사진 ───
   결재선과 정산표에 이름만 줄줄이 있으면 누가 누군지 안 읽힌다.
   사진은 profiles/<uid> 에 그림 자체로 들어간다 — 저장소가 공개라
   파일로 올리지 않는다. 180px 정사각으로 줄여서 넣는다. */
function MyPhoto() {
  const { profile, loaded, save } = useMyProfile()
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)

  async function pick(f: File | undefined) {
    if (!f) return
    setBusy(true)
    setMsg(null)
    try {
      const img = await readImage(f, 8)
      await save({ avatar: fitSquare(img, 180) })
      setMsg({ ok: true, t: '프로필 사진을 바꿨습니다' })
    } catch (e) {
      setMsg({ ok: false, t: '사진을 저장하지 못했습니다 — ' + (e instanceof Error ? e.message : String(e)) })
    } finally {
      setBusy(false)
      if (file.current) file.current.value = ''
    }
  }

  return (
    <section className="card">
      <h2>내 프로필 사진</h2>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        {profile.avatar ? (
          <img
            src={profile.avatar}
            alt="내 프로필 사진"
            style={{ width: 64, height: 64, borderRadius: '50%', display: 'block' }}
          />
        ) : (
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: '50%',
              background: 'var(--paper)',
              border: '1px solid var(--line)',
              display: 'grid',
              placeItems: 'center',
              color: 'var(--faint)',
              fontSize: 11.5,
            }}
          >
            없음
          </div>
        )}
        <div className="actions" style={{ margin: 0 }}>
          <button
            className="btn"
            disabled={busy || !loaded}
            onClick={() => file.current?.click()}
          >
            {busy ? '넣는 중…' : '사진 고르기'}
          </button>
          {profile.avatar ? (
            <button
              className="btn"
              disabled={busy || !loaded}
              onClick={() => {
                setBusy(true)
                void save({ avatar: '' })
                  .then(() => setMsg({ ok: true, t: '프로필 사진을 지웠습니다' }))
                  .catch(() => setMsg({ ok: false, t: '지우지 못했습니다' }))
                  .finally(() => setBusy(false))
              }}
            >
              지우기
            </button>
          ) : null}
        </div>
      </div>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {msg ? (
        <div className={msg.ok ? 'note n-info' : 'note n-bad'} style={{ marginTop: 10, fontSize: 12.5 }}>
          {msg.t}
        </div>
      ) : null}
      <p className="hint" style={{ marginTop: 10 }}>
        결재선과 사람 목록에 같이 보입니다. 가로세로 180픽셀로 줄여서
        넣습니다.
      </p>
    </section>
  )
}
