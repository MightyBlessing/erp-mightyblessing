import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useCollection, useDoc } from '../hooks/useCollection'
import { useMembers, nameOfWith } from '../hooks/useOrg'
import { put, patch } from '../services/docs'
import { paths } from '../routes/paths'
import {
  docStatus,
  currentStep,
  isMyTurn,
  canEditNow,
  DOC_STATUS_LABEL,
  DOC_KIND_LABEL,
  type Doc,
  type Step,
} from '../features/docs/doc'
import { won } from '../features/format'

export function DocPage({ edit = false }: { edit?: boolean }) {
  const { id } = useParams<{ id: string }>()
  const nav = useNavigate()
  const { session, me } = useAuth()
  const uid = session?.user.id ?? ''
  const members = useMembers()
  const d = useDoc<Doc>('docs', id)
  const { rows: all } = useCollection<Doc>('docs')
  void all

  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [memo, setMemo] = useState('')
  const [draft, setDraft] = useState<Partial<Doc> | null>(null)

  if (!d) {
    return (
      <div className="card">
        <div className="empty">
          <strong>없는 문서입니다</strong>
          지워졌거나 주소가 잘못됐을 수 있습니다.
          <div style={{ marginTop: 12 }}>
            <Link className="btn" to={paths.docs()}>
              문서 목록으로
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const st = docStatus(d)
  const canEdit = canEditNow(d, uid, me?.role === 'admin')
  const myTurn = isMyTurn(d, uid)
  const name = (u: string) => nameOfWith(members, u) || '이름 없음'
  const cur = draft ?? d

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setErr('')
    try {
      await fn()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  /** 결재선의 내 자리에 도장을 찍는다. 앞사람 승인은 건드리지 않는다. */
  async function stamp(state: Step['state']) {
    const i = currentStep(d!)
    if (i < 0) throw new Error('지금 결재할 자리가 없습니다')
    const steps = [...(d!.steps ?? [])]
    steps[i] = { ...steps[i], state, at: new Date().toISOString(), memo }
    await patch<Doc>('docs', d!.id, {
      steps,
      updatedAt: new Date().toISOString(),
    })
    setMemo('')
  }

  return (
    <div className="evcols">
      <div className="stack" style={{ minWidth: 0 }}>
        <section className="card">
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            {DOC_KIND_LABEL[d.type] ?? d.type}
          </div>
          {edit && canEdit ? (
            <input
              style={{ fontSize: 21, fontWeight: 700, margin: '2px 0 10px' }}
              value={cur.title ?? ''}
              onChange={(e) => setDraft({ ...cur, title: e.target.value })}
            />
          ) : (
            <div style={{ fontSize: 21, fontWeight: 700, margin: '2px 0 10px' }}>
              {d.title || '(제목 없음)'}
            </div>
          )}
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>
            {d.no || '번호 없음'}
            {d.date ? ` · ${d.date}` : ''} · {DOC_STATUS_LABEL[st]}
            {d.drafter ? ` · 기안 ${name(d.drafter)}` : ''}
          </div>
        </section>

        <section className="card">
          <h2>내용</h2>
          {edit && canEdit ? (
            <>
              <div className="field">
                <label htmlFor="dcBody">본문</label>
                <textarea
                  id="dcBody"
                  rows={10}
                  value={String(cur.bodyText ?? '')}
                  onChange={(e) => setDraft({ ...cur, bodyText: e.target.value })}
                />
              </div>
              <div className="row2">
                <div className="field">
                  <label htmlFor="dcAmt">금액</label>
                  <input
                    id="dcAmt"
                    type="number"
                    value={(cur.amount as number) ?? ''}
                    onChange={(e) =>
                      setDraft({ ...cur, amount: Number(e.target.value) })
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="dcDate">날짜</label>
                  <input
                    id="dcDate"
                    type="date"
                    value={String(cur.date ?? '')}
                    onChange={(e) => setDraft({ ...cur, date: e.target.value })}
                  />
                </div>
              </div>
              <div className="actions" style={{ marginTop: 10 }}>
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const { id: _x, ...body } = { ...d, ...cur } as Doc & { id?: string }
                      void _x
                      await put('docs', d.id, {
                        ...body,
                        updatedAt: new Date().toISOString(),
                      })
                      setDraft(null)
                      nav(paths.doc(d.id))
                    })
                  }
                >
                  저장
                </button>
                <Link className="btn" to={paths.doc(d.id)}>
                  그만두기
                </Link>
              </div>
            </>
          ) : (
            <>
              <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>
                {String(d.bodyText ?? '') || (
                  <span style={{ color: 'var(--faint)' }}>내용이 비어 있습니다.</span>
                )}
              </div>
              {typeof d.amount === 'number' && d.amount > 0 ? (
                <div style={{ marginTop: 12, fontWeight: 600 }}>
                  금액 {won(d.amount)}
                </div>
              ) : null}
              {canEdit ? (
                <div className="actions" style={{ marginTop: 12 }}>
                  <Link className="btn" to={paths.docEdit(d.id)}>
                    고치기
                  </Link>
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>

      <aside className="stack evside">
        <section className="card">
          <h2>결재선</h2>
          {!(d.steps ?? []).length ? (
            <div className="note n-info" style={{ fontSize: 12.5 }}>
              결재선이 아직 없습니다. 결재선을 넣어야 올릴 수 있습니다.
              <br />
              결재선을 짜는 화면은 아직 안 넘어왔습니다 — 그동안은 기존
              ERP에서 해주세요.
            </div>
          ) : (
            <div className="steps">
              {(d.steps ?? []).map((s, i) => (
                <div
                  key={i}
                  className={`step${
                    s.state === 'approved'
                      ? ' done'
                      : s.state === 'rejected'
                        ? ' bad'
                        : i === currentStep(d)
                          ? ' now'
                          : ''
                  }`}
                >
                  <span className="dot">
                    {s.state === 'approved' ? '✓' : s.state === 'rejected' ? '✕' : i + 1}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="t">
                      {name(s.uid)}
                      {s.role ? ` · ${s.role}` : ''}
                    </div>
                    <div className="m">
                      {s.state === 'approved'
                        ? `승인 · ${String(s.at ?? '').slice(0, 10)}`
                        : s.state === 'rejected'
                          ? `반려 · ${String(s.at ?? '').slice(0, 10)}`
                          : i === currentStep(d)
                            ? '지금 차례'
                            : '대기'}
                      {s.memo ? ` — ${s.memo}` : ''}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {myTurn ? (
            <div style={{ marginTop: 12 }}>
              <div className="field">
                <label htmlFor="dcMemo">의견 (선택)</label>
                <input
                  id="dcMemo"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="반려할 때는 이유를 적어주세요"
                />
              </div>
              <div className="actions">
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() => void run(() => stamp('approved'))}
                >
                  승인
                </button>
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      if (!memo.trim()) {
                        throw new Error('반려할 때는 이유를 적어주세요')
                      }
                      await stamp('rejected')
                    })
                  }
                >
                  반려
                </button>
              </div>
            </div>
          ) : null}

          {err ? (
            <div className="note n-bad" style={{ marginTop: 10 }}>
              {err}
            </div>
          ) : null}
        </section>

        <section className="card">
          <h2>인쇄 · 직인</h2>
          <div className="note n-info" style={{ fontSize: 12.5 }}>
            공문 미리보기와 PDF 저장은 아직 안 넘어왔습니다. 그동안은 기존
            ERP에서 뽑아주세요. 자료는 같은 곳을 봅니다.
          </div>
          <a
            className="btn"
            style={{ marginTop: 10 }}
            href={`https://erp-mightyblessing.vercel.app/#docs/${d.id}`}
          >
            기존 ERP에서 열기
          </a>
        </section>
      </aside>
    </div>
  )
}

