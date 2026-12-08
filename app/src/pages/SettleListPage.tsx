import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useCollection } from '../hooks/useCollection'
import { createEvent } from '../features/settle/event'
import { paths } from '../routes/paths'
import { compute } from '../features/settle/compute'
import { won } from '../features/format'
import type { MbEvent } from '../types/db'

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
  const { rows, loading, error } = useCollection<MbEvent>('events')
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
                    <td>{STATUS_LABEL[ev.status] ?? ev.status}</td>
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
