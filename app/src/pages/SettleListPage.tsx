import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useCollection } from '../hooks/useCollection'
import { createEvent } from '../features/settle/event'
import { looseCodes, codeParts } from '../features/settle/items'
import { patch } from '../services/docs'
import type { LedRowFull } from '../features/acct/ledger'
import { paths } from '../routes/paths'
import { compute } from '../features/settle/compute'
import { settleStage, stuckDays } from '../features/settle/todo'
import { useMembers, usePeople, useRoles } from '../hooks/useOrg'
import type { ApprovalRec } from '../features/settle/progress'
import { won } from '../features/format'
import type { MbEvent } from '../types/db'

type EvFull = MbEvent & { code?: string }

const STATUS_LABEL: Record<string, string> = {
  draft: '작성중',
  submitted: '결재중',
  acct: '회계 승인 대기',
  team: '팀원 확인 대기',
  ceo: '대표 결재 대기',
  paid: '지급완료',
  rejected: '반려',
}

export function SettleListPage() {
  const { rows, loading, error } = useCollection<EvFull>('events')
  const { rows: ledger } = useCollection<LedRowFull>('ledger')
  /* 「결재중」 한 단어로는 멈춘 건과 어제 올린 건이 같아 보인다.
     누구 차례인지와 며칠째인지를 목록에도 붙인다. */
  const { rows: approvals } = useCollection<ApprovalRec & { id: string }>('approvals')
  const roles = useRoles()
  const people = usePeople()
  const members = useMembers()
  const nav = useNavigate()
  const { session } = useAuth()
  const [busy, setBusy] = useState(false)

  /* 검색어와 걸러내기를 주소에 둔다. 그래야 "결재 대기만 보이는 화면"을
     그대로 복사해서 보낼 수 있다. (현영님 요청 중 "필터 및 검색 조건의 URL 반영") */
  const [sp, setSp] = useSearchParams()
  const q = sp.get('q') ?? ''
  const status = sp.get('status') ?? ''

  function setParam(k: string, v: string) {
    const next = new URLSearchParams(sp)
    if (v) next.set(k, v)
    else next.delete(k)
    // 글자를 칠 때마다 뒤로가기 기록이 쌓이면 뒤로가기가 못 쓰게 된다.
    setSp(next, { replace: true })
  }

  /* 장부에는 있는데 행사가 없는 코드들. 지난 행사는 회계 시트에서
     넘어온 세부항목 코드로만 남아 있어서 이 목록에 안 나왔다. */
  const loose = looseCodes(ledger, rows)

  async function makeFromCode(code: string) {
    setBusy(true)
    try {
      const { on, name } = codeParts(code)
      const id = await createEvent(session?.user.id ?? '')
      await patch<EvFull>('events', id, {
        code,
        name,
        ...(on ? { on } : {}),
      } as Partial<EvFull>)
      nav(paths.settle(id) + '?tab=acct')
    } finally {
      setBusy(false)
    }
  }

  if (error) return <div className="note n-bad">불러오기 실패: {error}</div>
  if (loading) return <div className="card"><div className="empty">불러오는 중…</div></div>

  const list = rows
    .filter((e) => (status ? e.status === status : true))
    .filter((e) => (q ? (e.name ?? '').includes(q) : true))
    .sort((a, b) => String(b.on ?? '').localeCompare(String(a.on ?? '')))

  return (
    <div className="stack">
      <section className="card">
        <div className="filterbar">
          <input
            value={q}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder="행사 이름으로 찾기"
            style={{ flex: '1 1 200px' }}
          />
          <select value={status} onChange={(e) => setParam('status', e.target.value)}>
            <option value="">상태 전체</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void createEvent(session?.user.id ?? '')
                .then((id) => nav(paths.settle(id)))
                .finally(() => setBusy(false))
            }}
          >
            행사 만들기
          </button>
        </div>
      </section>

      {loose.length ? (
        <section className="card">
          <h2>장부에만 있는 행사 {loose.length}개</h2>
          <p className="hint" style={{ margin: '-4px 0 12px' }}>
            회계 시트에서 넘어온 줄입니다. 행사로 만들어 두면 이 목록에
            뜨고, 그 행사 화면에서 수지와 세부내역을 바로 볼 수 있습니다.
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>행사 코드</th>
                  <th style={{ textAlign: 'right' }}>수입</th>
                  <th style={{ textAlign: 'right' }}>지출</th>
                  <th style={{ textAlign: 'right' }}>수지</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {loose.map((c) => (
                  <tr key={c.code}>
                    <td>
                      {c.code}
                      <span
                        style={{
                          color: 'var(--muted)',
                          fontSize: 12,
                          marginLeft: 6,
                        }}
                      >
                        {c.n}건
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {c.inn ? won(c.inn) : '—'}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {c.out ? won(c.out) : '—'}
                    </td>
                    <td
                      style={{
                        textAlign: 'right',
                        whiteSpace: 'nowrap',
                        color: c.net < 0 ? 'var(--bad)' : 'inherit',
                      }}
                    >
                      {won(c.net)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        className="btn sm"
                        disabled={busy}
                        onClick={() => void makeFromCode(c.code)}
                      >
                        행사로 만들기
                      </button>
                    </td>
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
            <strong>행사가 없습니다</strong>
            {q || status
              ? '조건에 맞는 행사가 없습니다.'
              : '「행사 만들기」를 누르면 정산표가 열립니다.'}
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>행사</th>
                <th>날짜</th>
                <th>인원</th>
                <th style={{ textAlign: 'right' }}>지급액</th>
                <th>상태</th>
              </tr>
            </thead>
            <tbody>
              {list.map((ev) => {
                const c = compute(ev)
                return (
                  <tr key={ev.id}>
                    <td>
                      <Link to={paths.settle(ev.id)}>{ev.name || '(이름 없음)'}</Link>
                    </td>
                    <td>{ev.on || '—'}</td>
                    <td>{(ev.members ?? []).length}명</td>
                    <td style={{ textAlign: 'right' }}>{won(c.payTotal)}</td>
                    <td>
                      {STATUS_LABEL[ev.status] ?? ev.status}
                      {ev.status === 'submitted' ? (
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {settleStage(ev, { approvals, roles, people, members })}
                          {stuckDays(ev) > 0 ? ` · ${stuckDays(ev)}일째` : ''}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
