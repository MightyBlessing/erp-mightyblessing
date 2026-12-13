import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useCollection, useDoc } from '../hooks/useCollection'
import { useMembers, useRoles, nameOfWith } from '../hooks/useOrg'
import { put, newId } from '../services/docs'
import { paths, docTabs, type DocTab } from '../routes/paths'
import {
  docList,
  docStatus,
  docTurn,
  DOC_STATUS_LABEL,
  DOC_KIND_LABEL,
  type Doc,
} from '../features/docs/doc'
import { FORMS, FORM_GROUPS } from '../features/docs/forms'
import { newDocBody, type OrgConf } from '../features/docs/new'
import { docAmount } from '../features/docs/preview'
import { settleTodos, settleOpen } from '../features/settle/todo'
import { usePeople } from '../hooks/useOrg'
import { compute } from '../features/settle/compute'
import type { ApprovalRec } from '../features/settle/progress'
import type { MbEvent } from '../types/db'
import { won } from '../features/format'

export function DocListPage() {
  const { tab } = useParams<{ tab: string }>()
  const nav = useNavigate()
  const { session } = useAuth()
  const uid = session?.user.id ?? ''
  const members = useMembers()
  const roles = useRoles()
  const org = useDoc<OrgConf>('config', 'org')
  const { rows: all, loading } = useCollection<Doc>('docs')
  /* ── 정산도 결재할 것이다 ──
     회계가 「결재할 문서」를 열어 비어 있는 걸 보고 할 일이 없는 줄
     알았다. 정작 정산이 자기 승인을 기다리고 있었다. 결재 기록은
     approvals 하나로 두고 목록에서만 같이 보여준다. */
  const people = usePeople()
  const { rows: events } = useCollection<MbEvent>('events')
  const { rows: apprRows } = useCollection<ApprovalRec & { id: string }>('approvals')

  const [sp, setSp] = useSearchParams()
  const q = sp.get('q') ?? ''
  const grp = sp.get('g') ?? '전체'

  const [busy, setBusy] = useState(false)

  const ok = (docTabs as readonly string[]).includes(tab ?? '')
  if (!ok) return <Navigate to={paths.docs()} replace />
  const t = tab as DocTab

  function setParam(k: string, v: string) {
    const next = new URLSearchParams(sp)
    if (v && v !== '전체') next.set(k, v)
    else next.delete(k)
    setSp(next, { replace: true })
  }

  /* ── 문서 작성: 양식 고르개 ── */
  if (t === 'new') {
    const cards = FORMS.filter((f) => grp === '전체' || f.g === grp)
    return (
      <div className="stack">
        <section className="card">
          <h2>어떤 문서를 만드시겠습니까</h2>
          <div className="tabs" style={{ margin: '10px 0 0' }}>
            {FORM_GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={grp === g ? 'true' : 'false'}
                onClick={() => setParam('g', g)}
              >
                {g}
              </button>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="forms">
            {cards.map((f) => (
              <button
                key={f.k}
                type="button"
                className="form-card"
                disabled={busy}
                onClick={() => {
                  if (f.k === 'settle') {
                    nav(paths.settles())
                    return
                  }
                  setBusy(true)
                  const id = newId('d')
                  /* 빈 종이로 열지 않는다. 서식이 정한 인사말·항목·
                     결재선을 넣어서 연다 — 무엇을 채워야 하는지
                     화면이 먼저 말해줘야 한다. */
                  void put(
                    'docs',
                    id,
                    newDocBody(f.k, {
                      all,
                      uid,
                      title: f.t,
                      org: org ?? {},
                      accountingUid: Object.keys(roles).find(
                        (u) => roles[u] === 'accounting',
                      ),
                    }) as Record<string, unknown>,
                  )
                    .then(() => nav(paths.docEdit(id)))
                    .finally(() => setBusy(false))
                }}
              >
                <div className="fi">{f.i}</div>
                <div className="ft">{f.t}</div>
                <div className="fd">{f.d}</div>
              </button>
            ))}
          </div>
        </section>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="card">
        <div className="empty">불러오는 중…</div>
      </div>
    )
  }

  const settles: { ev: MbEvent; what: string }[] =
    t === 'todo'
      ? settleTodos({ events, approvals: apprRows, roles, people, members, uid })
      : t === 'progress' || t === 'all'
        ? settleOpen(events).map((ev) => ({ ev, what: '결재중' }))
        : []

  let list = docList(all, t, uid)
  if (q) {
    list = list.filter((d) =>
      `${d.title ?? ''} ${d.no ?? ''}`.toLowerCase().includes(q.toLowerCase()),
    )
  }

  const name = (u: string | null) => (u ? nameOfWith(members, u) || '이름 없음' : '—')

  return (
    <div className="stack">
      <section className="card">
        <div className="filterbar">
          <input
            value={q}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder="제목이나 문서번호로 찾기"
            style={{ flex: '1 1 220px' }}
          />
          <Link className="btn primary" to={paths.docs('new')}>
            문서 작성
          </Link>
        </div>
      </section>

      {/* 정산은 행사 화면에서 결재한다. 여기서는 「여기도 있다」만
          알리고 넘긴다 — 결재 단추를 두 군데 두면 어느 쪽이 진짜인지
          헷갈리고, 한쪽만 눌린 상태가 생긴다. */}
      {settles.length ? (
        <section className="card">
          <h2>
            행사 정산
            <span className="gradefee" style={{ marginLeft: 8 }}>
              {t === 'todo' ? '내 차례입니다' : '아직 안 끝났습니다'}
            </span>
          </h2>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>행사</th>
                  <th>할 일</th>
                  <th className="num">지급액</th>
                </tr>
              </thead>
              <tbody>
                {settles.map(({ ev, what }) => (
                  <tr key={ev.id}>
                    <td>
                      <Link to={paths.settle(ev.id)}>
                        <b>{ev.name || '(이름 없음)'}</b>
                      </Link>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {ev.on ?? '날짜 없음'}
                      </div>
                    </td>
                    <td>{what}</td>
                    <td className="num">{won(compute(ev).payTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="card">
        {!list.length ? (
          <div className="empty">
            <strong>문서가 없습니다</strong>
            {q
              ? '찾는 조건에 맞는 문서가 없습니다.'
              : settles.length
                ? '전자결재 문서는 없습니다. 위의 정산이 기다리고 있습니다.'
                : ''}
          </div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>문서</th>
                  <th>종류</th>
                  <th>기안</th>
                  <th>차례</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {list.map((d) => {
                  const st = docStatus(d)
                  return (
                    <tr key={d.id}>
                      <td>
                        <Link to={paths.doc(d.id)}>
                          <b>{d.title || '(제목 없음)'}</b>
                        </Link>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {d.no || '번호 없음'}
                          {d.date ? ` · ${d.date}` : ''}
                          {docAmount(d) > 0 ? ` · ${won(docAmount(d))}` : ''}
                        </div>
                      </td>
                      <td>{DOC_KIND_LABEL[d.type] ?? d.type}</td>
                      <td>{name(d.drafter ?? null)}</td>
                      <td>{name(docTurn(d))}</td>
                      <td>{DOC_STATUS_LABEL[st]}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
