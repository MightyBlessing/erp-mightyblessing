import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useCollection, useDoc } from '../hooks/useCollection'
import { useMembers, useBrand, useRoles, nameOfWith } from '../hooks/useOrg'
import {
  addCoop,
  addStep,
  coopPick,
  moveStep,
  pickable,
  removeStep,
  stepRoleLabel,
} from '../features/docs/line'
import { put, patch } from '../services/docs'
import { paths } from '../routes/paths'
import { docSay, type DocMove } from '../features/slack/doc'
import { here, slackSay } from '../features/slack/send'
import type { SlackConf } from '../features/slack/conf'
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
import { savePdf, printDoc } from '../features/docs/pdf'
import type { PreviewCtx } from '../features/docs/preview'
import { DocPaper } from '../components/DocPaper'
import { won } from '../features/format'
import type { MbEvent } from '../types/db'

export function DocPage({ edit = false }: { edit?: boolean }) {
  const { id } = useParams<{ id: string }>()
  const nav = useNavigate()
  const { session, me } = useAuth()
  const uid = session?.user.id ?? ''
  const members = useMembers()
  const roles = useRoles()
  const brand = useBrand()
  const slack = useDoc<SlackConf>('config', 'slack') ?? {}
  const d = useDoc<Doc>('docs', id)
  const { rows: events } = useCollection<MbEvent>('events')

  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [memo, setMemo] = useState('')
  const [draft, setDraft] = useState<Partial<Doc> | null>(null)
  /* PDF 만드는 중에는 단추를 잠근다. 두 번 누르면 찍던 종이가
     사라져서 만들다 만다. */
  const [pdfBusy, setPdfBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null)
  const [lnQ, setLnQ] = useState('')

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

  /* 미리보기·PDF·인쇄가 셋 다 이 하나를 쓴다. 로고·직인·이름이
     화면과 종이에서 달라지면 안 된다. */
  const ctx: PreviewCtx = {
    logo: brand.logo,
    seal: brand.seal,
    nameOf: (u) => nameOfWith(members, u) || '알 수 없음',
    eventName: (evId) => events.find((e) => e.id === evId)?.name ?? '',
  }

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
    /* 찍기 전 문서로 알리면 결재선이 한 칸 뒤처져 보인다 — 방금
       승인한 사람이 아직 「대기」로 나간다. */
    tell({ ...d!, steps }, state === 'rejected' ? 'reject' : 'approve')
  }

  /* 사람들이 하루 종일 보는 건 슬랙이다. ERP 안에만 띄워 두면 안 본다.
     알림 하나 못 보냈다고 결재가 안 된 것이 되면 안 되니, 보낸 뒤에
     결과를 보지 않는다 (slackSay 는 던지지 않는다). */
  function tell(after: Doc, move: DocMove) {
    const out = docSay(
      after,
      move,
      {
        nameOf: (u) => nameOfWith(members, u) || '알 수 없음',
        mailOf: (u) => members[u]?.email ?? '',
        me: me?.name || '누군가',
        here: here(),
      },
      slack,
    )
    if (out) void slackSay(slack, out.kind, out.say)
  }

  /** 결재선을 고친다. 작성중일 때만 부른다. */
  function setSteps(steps: Step[]) {
    void patch<Doc>('docs', d!.id, { steps, updatedAt: new Date().toISOString() })
  }

  const steps = d.steps ?? []
  const coop = coopPick(d, roles)
  /* 결재선은 작성중일 때만 짠다. 결재가 돌기 시작한 뒤에 사람을
     넣거나 빼면, 이미 승인한 사람이 못 본 자리가 생긴다. */
  const lineEditable = st === 'draft' && canEdit
  const canPick = lineEditable ? pickable(steps, members, lnQ).slice(0, 8) : []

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
                      /* 결재가 돌기 시작한 뒤에 내용이 바뀌면, 이미
                         도장을 찍은 사람이 무엇에 찍었는지 달라진다. */
                      if (st !== 'draft') tell({ ...d, ...cur }, 'edit')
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

        {/* 종이 그대로의 미리보기. 여기 보이는 것이 곧 PDF 와 인쇄물이다 —
            같은 코드로 그리고 같은 규칙으로 장을 나눈다. */}
        <section className="card">
          <h2>미리보기</h2>
          <DocPaper doc={cur as Doc} ctx={ctx} />
          <p className="hint" style={{ marginTop: 10 }}>
            A4 한 장 크기 그대로입니다. 옅은 가로선이 장이 넘어가는
            자리입니다.
          </p>
        </section>
      </div>

      <aside className="stack evside">
        <section className="card">
          <h2>결재선</h2>
          {!steps.length ? (
            <div className="note n-info" style={{ fontSize: 12.5 }}>
              결재선이 아직 없습니다. 결재선을 넣어야 올릴 수 있습니다.
            </div>
          ) : (
            <div className="steps">
              {steps.map((s, i) => (
                <div
                  key={i}
                  className={`step${
                    s.state === 'approved'
                      ? ' done'
                      : s.state === 'rejected'
                        ? ' bad'
                        : i === currentStep(d) && st !== 'draft'
                          ? ' now'
                          : ''
                  }`}
                >
                  <span className="dot">
                    {s.state === 'approved' ? '✓' : s.state === 'rejected' ? '✕' : i + 1}
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="t">
                      {name(s.uid)} · {stepRoleLabel(s, i)}
                    </div>
                    <div className="m">
                      {s.state === 'approved'
                        ? `승인 · ${String(s.at ?? '').slice(0, 10)}`
                        : s.state === 'rejected'
                          ? `반려 · ${String(s.at ?? '').slice(0, 10)}`
                          : /* 아직 안 올린 문서는 아무도 차례가 아니다.
                               「지금 차례」라고 적으면 기다리는 사람이
                               생긴다 — 결재는 시작도 안 했는데. */
                            i === currentStep(d) && st !== 'draft'
                            ? '지금 차례'
                            : '대기'}
                      {s.memo ? ` — ${s.memo}` : ''}
                    </div>
                  </div>
                  {lineEditable ? (
                    <span style={{ whiteSpace: 'nowrap' }}>
                      <button
                        className="btn sm"
                        aria-label="위로"
                        disabled={i === 0}
                        onClick={() => setSteps(moveStep(steps, i, -1))}
                      >
                        ↑
                      </button>{' '}
                      <button
                        className="btn sm"
                        aria-label="아래로"
                        disabled={i === steps.length - 1}
                        onClick={() => setSteps(moveStep(steps, i, 1))}
                      >
                        ↓
                      </button>{' '}
                      <button
                        className="btn sm"
                        aria-label="결재자 빼기"
                        onClick={() => setSteps(removeStep(steps, i))}
                      >
                        ×
                      </button>
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {lineEditable ? (
            <>
              <div className="field" style={{ marginTop: 12 }}>
                <label htmlFor="lnQ">결재자 추가</label>
                <input
                  id="lnQ"
                  value={lnQ}
                  onChange={(e) => setLnQ(e.target.value)}
                  placeholder="이름이나 메일로 찾기"
                  autoComplete="off"
                />
              </div>
              {!canPick.length ? (
                <p className="hint">더 넣을 사람이 없습니다.</p>
              ) : (
                <div className="acts">
                  {canPick.map((u) => (
                    <button
                      key={u}
                      className="btn sm"
                      onClick={() => {
                        setSteps(addStep(steps, u))
                        setLnQ('')
                      }}
                    >
                      + {nameOfWith(members, u) || u}
                    </button>
                  ))}
                </div>
              )}

              {coop.length ? (
                <>
                  <div className="actions" style={{ marginTop: 8 }}>
                    <button
                      className="btn sm"
                      onClick={() => setSteps(addCoop(steps, coop[0]))}
                    >
                      + 회계 협조
                    </button>
                  </div>
                  <p className="hint" style={{ margin: '6px 0 0' }}>
                    돈이 나가는 문서는 회계가 한 번 보는 게 안전합니다. 통장에
                    돈이 있는지, 계정과목이 맞는지를 봅니다.
                  </p>
                </>
              ) : null}

              <p className="hint" style={{ marginTop: 8 }}>
                위에서부터 순서대로 결재합니다.
              </p>

              {steps.length ? (
                <div className="actions" style={{ marginTop: 10 }}>
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await patch<Doc>('docs', d!.id, {
                          status: 'submitted',
                          updatedAt: new Date().toISOString(),
                        })
                        tell({ ...d!, status: 'submitted' }, 'submit')
                      })
                    }
                  >
                    결재 올리기
                  </button>
                </div>
              ) : null}
            </>
          ) : null}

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
          <div className="acts">
            <button
              className="btn primary"
              disabled={pdfBusy}
              onClick={() =>
                void savePdf(d!, ctx, (kind, text) => setMsg({ kind, text }), setPdfBusy)
              }
            >
              {pdfBusy ? '만드는 중…' : 'PDF 저장'}
            </button>
            <button
              className="btn"
              disabled={pdfBusy}
              onClick={() => printDoc(d!, ctx, (kind, text) => setMsg({ kind, text }))}
            >
              인쇄
            </button>
          </div>
          {msg ? (
            <div
              className={msg.kind === 'bad' ? 'note n-bad' : 'note n-info'}
              style={{ marginTop: 10, fontSize: 12.5 }}
            >
              {msg.text}
            </div>
          ) : null}
          <p className="hint" style={{ marginTop: 10 }}>
            {st === 'approved'
              ? brand.seal
                ? '승인이 끝난 문서라 직인이 찍힙니다.'
                : '직인이 아직 등록되지 않았습니다. 설정에서 올려주세요.'
              : '직인은 승인이 끝난 뒤에 찍힙니다. 그 전에는 자리만 보입니다.'}
          </p>
        </section>
      </aside>
    </div>
  )
}

