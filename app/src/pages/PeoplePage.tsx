/* ─── 명부 ───
   정산표의 이름칸이 고르는 목록이자, 그 이름을 ERP 계정에 잇는 자리다.

   옛 ERP 에만 있던 화면이라, 새 앱으로 옮겨 온 뒤로는 끈이 끊어져도
   이을 방법이 없었다. 명부에 이름은 있는데 계정이 안 붙어 있으면
   정산표에서 「팀원 확인」을 누를 수가 없다 — 그래서 과반이 영영
   안 차고, 화면에는 「계정 없는 분 ○명」으로만 보인다.

   여기서는 그 ○명이 누구인지 이름으로 보여주고, 한 번에 잇는다. */

import { useState } from 'react'
import { useAuth } from '../services/auth'
import { useCollection } from '../hooks/useCollection'
import { useMembers, useRoles } from '../hooks/useOrg'
import { newId, patch, put } from '../services/docs'
import {
  linkCount,
  linkRows,
  memberName,
  membersNotInPeople,
  namesNotInPeople,
  type PersonFull,
} from '../features/people/link'
import type { Member, MbEvent } from '../types/db'

export function PeoplePage() {
  const { session, me } = useAuth()
  const roles = useRoles()
  const members = useMembers()
  const { byId: peopleById } = useCollection<PersonFull>('people')
  const { rows: events } = useCollection<MbEvent>('events')

  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')

  const uid = session?.user.id ?? ''
  const role = roles[uid]
  const canEdit = role === 'accounting' || role === 'ceo' || me?.role === 'admin'

  const people = Object.fromEntries(peopleById) as Record<string, PersonFull>
  const rows = linkRows(people, members)
  const n = linkCount(rows)
  const noPerson = membersNotInPeople(people, members)
  const loose = namesNotInPeople(events, people)

  /* 이미 누가 쓰고 있는 계정은 고르기 목록에서 표시해 둔다.
     같은 계정을 두 사람에게 붙이면 둘 다 반쯤 틀린 상태가 된다. */
  const used = new Map<string, string>()
  for (const r of rows) if (r.uid) used.set(r.uid, String(r.p.name ?? ''))

  const memberList = Object.values(members).sort((a, b) =>
    memberName(members, a.uid).localeCompare(memberName(members, b.uid), 'ko'),
  )

  const shown = q.trim()
    ? rows.filter((r) => String(r.p.name ?? '').includes(q.trim()))
    : rows

  async function run(tag: string, job: () => Promise<string>) {
    if (busy) return
    setBusy(tag)
    setErr('')
    setMsg('')
    try {
      setMsg(await job())
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy('')
    }
  }

  const link = (pid: string, to: string) =>
    run('one:' + pid, async () => {
      await patch<PersonFull>('people', pid, { uid: to })
      return to
        ? `${people[pid]?.name ?? '이 사람'} 님을 ${memberName(members, to)} 계정에 이었습니다.`
        : `${people[pid]?.name ?? '이 사람'} 님의 계정 연결을 풀었습니다.`
    })

  const linkAllGuess = () =>
    run('all', async () => {
      const todo = rows.filter((r) => !r.uid && r.guess)
      for (const r of todo) await patch<PersonFull>('people', r.p.id, { uid: r.guess })
      return `${todo.length}명을 계정에 이었습니다.`
    })

  const addMembers = () =>
    run('mem', async () => {
      for (const m of noPerson) {
        await put('people', newId('p'), {
          name: memberName(members, m.uid),
          uid: m.uid,
          email: m.email ?? '',
        })
      }
      return `${noPerson.length}명을 명부에 올렸습니다.`
    })

  const addLoose = () =>
    run('loose', async () => {
      for (const x of loose) await put('people', newId('p'), { name: x.n })
      return `${loose.length}명을 명부에 올렸습니다. 계정 잇기는 아래에서 하세요.`
    })

  return (
    <div className="stack">
      <section className="card">
        <h2>명부</h2>
        <div style={{ color: 'var(--muted)', fontSize: 13 }}>
          명부 {n.all}명 · 계정과 이어진 분 {n.linked}명 ·{' '}
          <b style={{ color: n.unlinked ? 'var(--warn)' : 'var(--ink)' }}>
            안 이어진 분 {n.unlinked}명
          </b>
        </div>
        <p className="hint" style={{ marginTop: 10 }}>
          정산표의 「팀원 확인」은 <b>계정에 이어진 분</b>만 누를 수 있습니다. 명부에
          이름만 있고 계정이 안 붙어 있으면 그 분은 과반 셈에서 빠집니다.
        </p>

        {!canEdit ? (
          <div className="note n-info" style={{ marginTop: 10, fontSize: 12.5 }}>
            명부는 회계·대표와 관리자만 고칠 수 있습니다.
          </div>
        ) : null}
        {msg ? (
          <div className="note n-ok" style={{ marginTop: 10 }}>
            {msg}
          </div>
        ) : null}
        {err ? (
          <div className="note n-bad" style={{ marginTop: 10 }}>
            {err}
          </div>
        ) : null}

        {canEdit && n.guess ? (
          <div className="note n-warn" style={{ marginTop: 10 }}>
            <b>이름으로 보아 이을 수 있는 분이 {n.guess}명</b> 있습니다 —{' '}
            {rows
              .filter((r) => !r.uid && r.guess)
              .map((r) => `${r.p.name} → ${memberName(members, r.guess)}`)
              .join(' · ')}
            <div className="actions" style={{ marginTop: 10 }}>
              <button
                className="btn primary sm"
                disabled={Boolean(busy)}
                onClick={() => void linkAllGuess()}
              >
                {busy === 'all' ? '잇는 중…' : `${n.guess}명 한 번에 잇기`}
              </button>
            </div>
          </div>
        ) : null}

        {n.dead ? (
          <div className="note n-bad" style={{ marginTop: 10 }}>
            <b>없는 계정을 가리키는 분이 {n.dead}명</b> 있습니다. 계정을 지웠거나
            잘못 적힌 것입니다 — 아래에서 다시 골라주세요.
          </div>
        ) : null}
      </section>

      {noPerson.length ? (
        <section className="card">
          <h2>명부에 없는 계정 {noPerson.length}명</h2>
          <p className="hint" style={{ margin: '0 0 10px' }}>
            로그인은 하는데 명부에 없는 분들입니다. 올려두면 정산표 이름칸에서
            바로 고를 수 있습니다.
          </p>
          <div style={{ fontSize: 13 }}>
            {noPerson.map((m: Member) => memberName(members, m.uid)).join(' · ')}
          </div>
          {canEdit ? (
            <div className="actions" style={{ marginTop: 10 }}>
              <button
                className="btn sm"
                disabled={Boolean(busy)}
                onClick={() => void addMembers()}
              >
                {busy === 'mem' ? '올리는 중…' : `${noPerson.length}명 명부에 올리기`}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {loose.length ? (
        <section className="card">
          <h2>정산표에만 있는 이름 {loose.length}명</h2>
          <p className="hint" style={{ margin: '0 0 10px' }}>
            정산표에 글자로만 적혀 있어서 사람 단위로 합산되지 않습니다. 같은 분께
            두 번 드린 돈이 두 사람 몫으로 보입니다.
          </p>
          <div style={{ fontSize: 13 }}>
            {loose.map((x) => `${x.n} (${x.c}줄)`).join(' · ')}
          </div>
          {canEdit ? (
            <div className="actions" style={{ marginTop: 10 }}>
              <button
                className="btn sm"
                disabled={Boolean(busy)}
                onClick={() => void addLoose()}
              >
                {busy === 'loose' ? '올리는 중…' : `${loose.length}명 명부에 올리기`}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="card">
        <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ flex: 1 }}>사람과 계정</span>
          <input
            value={q}
            placeholder="이름으로 찾기"
            onChange={(e) => setQ(e.target.value)}
            style={{ maxWidth: 180, fontWeight: 400 }}
          />
        </h2>

        {!shown.length ? (
          <div className="empty" style={{ padding: '24px 8px' }}>
            <strong>{q ? '찾는 사람이 없습니다' : '아직 명부가 비어 있습니다'}</strong>
            {q ? '' : '행사에 참여하는 분을 여기 올려두면 정산표에서 고를 수 있습니다.'}
          </div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>이름</th>
                  <th>ERP 계정</th>
                  <th>메일</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.p.id}>
                    <td>
                      <b>{r.p.name || '(이름 없음)'}</b>
                      {r.p.taxRole ? (
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {r.p.taxRole}
                        </div>
                      ) : null}
                    </td>
                    <td style={{ minWidth: 200 }}>
                      <select
                        value={r.uid}
                        disabled={!canEdit || Boolean(busy)}
                        onChange={(e) => void link(r.p.id, e.target.value)}
                      >
                        <option value="">
                          {r.dead ? '— 없는 계정 —' : r.guess ? `안 이어짐 (${memberName(members, r.guess)} 같습니다)` : '안 이어짐'}
                        </option>
                        {memberList.map((m) => {
                          const who = used.get(m.uid)
                          return (
                            <option key={m.uid} value={m.uid}>
                              {memberName(members, m.uid)}
                              {who && who !== r.p.name ? ` — 이미 ${who}` : ''}
                            </option>
                          )
                        })}
                      </select>
                    </td>
                    <td style={{ color: 'var(--muted)', fontSize: 12.5 }}>
                      {r.uid ? (members[r.uid]?.email ?? '') : r.p.email || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint" style={{ marginTop: 10 }}>
          주민등록번호는 넣지 않습니다. 법상 암호화해서 보관해야 해서, 넣을지부터
          정하고 붙입니다.
        </p>
      </section>
    </div>
  )
}
