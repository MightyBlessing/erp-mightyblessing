import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useCollection, useDoc } from '../hooks/useCollection'
import { useMembers, useBrand, useRoles, nameOfWith } from '../hooks/useOrg'
import { useNotify } from '../hooks/useNotif'
import {
  addCoop,
  addStep,
  coopPick,
  drafterFirst,
  moveStep,
  pickable,
  removeStep,
  stepRoleLabel,
} from '../features/docs/line'
import { put, patch, remove } from '../services/docs'
import { paths } from '../routes/paths'
import { docSay, docLabel, type DocMove } from '../features/slack/doc'
import { docNotifs } from '../features/docs/notify'
import { dueSay, paidSay } from '../features/slack/pay'
import {
  PAY_LABEL,
  paidOn,
  payLate,
  payOf,
  payState,
  schedOn,
} from '../features/acct/pay'
import { payExpense, setSched } from '../features/acct/payActions'
import { here, slackSay } from '../features/slack/send'
import type { SlackConf } from '../features/slack/conf'
import {
  docStatus,
  nextDocNo,
  currentStep,
  isMyTurn,
  canEditNow,
  DOC_STATUS_LABEL,
  docKind,
  PAYROLL_FORM,
  type Doc,
  type Step,
} from '../features/docs/doc'
import { DocEdit } from '../features/docs/DocEdit'
import { missingFields } from '../features/docs/validate'
import { docDiff, docDiffLine, docMoneyHit, type DocDiffRow } from '../features/docs/docdiff'

interface DocLog {
  at: string
  by: string
  fields: DocDiffRow[]
}
import { savePdf, printDoc } from '../features/docs/pdf'
import type { PreviewCtx } from '../features/docs/preview'
import { DocPaper } from '../components/DocPaper'
import { Evidence } from '../components/Evidence'
import { expTotal } from '../features/docs/preview'
import { won, today, ymdhm } from '../features/format'
import type { Bank, LedgerRow, MbEvent } from '../types/db'

export function DocPage({ edit = false }: { edit?: boolean }) {
  const { id } = useParams<{ id: string }>()
  const nav = useNavigate()
  const { session, me } = useAuth()
  const uid = session?.user.id ?? ''
  const members = useMembers()
  const roles = useRoles()
  const brand = useBrand()
  const slack = useDoc<SlackConf>('config', 'slack') ?? {}
  const notify = useNotify()
  const [showLog, setShowLog] = useState(false)
  const [delOn, setDelOn] = useState(false)
  const d = useDoc<Doc>('docs', id)
  /* 번호를 매기려면 이미 나간 번호를 다 봐야 한다. */
  const { rows: allDocs } = useCollection<Doc>('docs')
  const { rows: events } = useCollection<MbEvent>('events')
  const { rows: banks } = useCollection<Bank>('banks')
  const { byId: ledgerById } = useCollection<LedgerRow>('ledger')

  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [memo, setMemo] = useState('')
  const [draft, setDraft] = useState<Partial<Doc> | null>(null)
  /* PDF 만드는 중에는 단추를 잠근다. 두 번 누르면 찍던 종이가
     사라져서 만들다 만다. */
  const [pdfBusy, setPdfBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null)
  const [lnQ, setLnQ] = useState('')
  /* 지급 처리. 이체일을 안 고르면 오늘이다 — 사람이 달력을 건드려야만
     값이 잡히던 옛 버그를 되살리지 않으려고 처음부터 채워 둔다. */
  const [sched, setSchedOn] = useState(today())
  const [payOn, setPayOn] = useState(today())
  const [payMemo, setPayMemo] = useState('')
  const [payBank, setPayBank] = useState('')
  const [confirmPay, setConfirmPay] = useState(false)
  /* 지급 결과는 지급 카드 안에 남는다. 인쇄 쪽 알림칸을 같이 쓰면
     「장부에 넣었습니다」가 PDF 메시지 자리에 뜬다. */
  const [payMsg, setPayMsg] = useState('')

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

  /** 작성한 것을 저장한다. send 면 결재까지 올린다.
   *  임시저장은 제자리에 남는다 — 긴 서식을 쓰다가 한 번 저장하려고
   *  화면이 닫히면, 다시 「고치기」를 눌러 들어와야 한다. */
  async function save(send: boolean) {
    const body = { ...d!, ...cur } as Doc
    /* 화면에서만 맨 위에 세워 둔 기안 칸을 여기서 실제로 박는다.
       슬랙에서 온 초안은 결재선이 비어 있어, 안 박으면 보이는 것과
       저장되는 것이 어긋난다. */
    if (st === 'draft') {
      body.steps = drafterFirst(body.steps ?? [], String(body.drafter ?? ''))
    }
    const miss = send ? missingFields(body) : []
    if (miss.length) {
      throw new Error(miss.join(' · ') + '을(를) 채워주세요')
    }
    if (send && st === 'draft' && !(body.steps ?? []).length) {
      throw new Error('결재선을 먼저 넣어주세요')
    }
    const { id: _x, ...rest } = body as Doc & { id?: string }
    void _x
    /* 결재가 돌기 시작한 뒤의 수정은 기록으로 남긴다. 정산에는
       「고친 내역」이 붙었는데 문서에는 없었다 — 알림만 가고
       무엇이 어떻게 바뀌었는지는 아무 데도 안 남았다. */
    const rows = st !== 'draft' ? docDiff(d, body as Doc) : []
    const next: Record<string, unknown> = {
      ...rest,
      updatedAt: new Date().toISOString(),
    }
    if (rows.length) {
      next.log = [
        ...((d?.log as DocLog[] | undefined) ?? []),
        { at: new Date().toISOString(), by: uid, fields: rows },
      ]
    }
    if (send && st === 'draft') next.status = 'submitted'
    await put('docs', d!.id, next)
    setDraft(null)
    if (send && st === 'draft') {
      tell({ ...body, status: 'submitted' }, 'submit')
      nav(paths.doc(d!.id))
      return
    }
    /* 결재가 돌기 시작한 뒤에 내용이 바뀌면, 이미 도장을 찍은 사람이
       무엇에 찍었는지 달라진다. */
    if (st !== 'draft') {
      tell(body, 'edit')
      /* 도장을 찍은 사람은 자기가 본 것이 달라진 것이다. 슬랙만
         보내고 앱 안에는 안 남기면, 슬랙을 안 보는 사람은 모른다. */
      const signed = [
        ...new Set((d?.steps ?? []).filter((s) => s.state === 'approved').map((s) => s.uid)),
      ].filter((u) => u && u !== uid)
      if (signed.length && rows.length) {
        notify(
          signed,
          `${me?.name || '누군가'} 님이 「${docLabel(d!)}」을(를) 고쳤습니다 — ${docDiffLine(rows)}` +
            (docMoneyHit(rows) ? ' · 돈에 관한 칸입니다' : ''),
          d!.id,
        )
      }
    }
    if (send) nav(paths.doc(d!.id))
  }

  /** 지급 완료. 장부에 못 넣었어도 지급은 기록된 것이다 —
   *  두 가지를 한 메시지로 뭉개면 돈이 나갔는지 아닌지가 흐려진다. */
  async function doPay() {
    const keep = payOf(d!).schedOn ?? ''
    const out = await payExpense(d!, {
      on: payOn,
      memo: payMemo,
      bank: payBank,
      uid,
      ledger: ledgerById as Map<string, LedgerRow>,
      evName: d!.eventId ? (events.find((e) => e.id === d!.eventId)?.name ?? '') : '',
    })
    setConfirmPay(false)
    setPayMsg(
      out.ledger
        ? '지급 완료 · 장부에 넣었습니다'
        : '지급 완료로 기록했습니다. 통장을 안 골라서 장부에는 줄이 생기지 않았습니다 — 돈은 나갔으니 장부에서 직접 넣어주세요.',
    )
    void slackSay(
      slack,
      'paid',
      paidSay(
        d!,
        { on: payOn, by: me?.name || '', bank: bankName(payBank), keepSched: keep },
        slack,
        here(),
      ),
      { topic: 'doc' },
    )
    notify(
      [String(d!.drafter ?? '')],
      '「' + docLabel(d!) + '」 ' + won(expTotal(d!)) + ' 지급이 끝났습니다',
      d!.id,
    )
  }

  /** 결재선의 내 자리에 도장을 찍는다. 앞사람 승인은 건드리지 않는다. */
  async function stamp(state: Step['state']) {
    const i = currentStep(d!)
    if (i < 0) throw new Error('지금 결재할 자리가 없습니다')
    const steps = [...(d!.steps ?? [])]
    steps[i] = { ...steps[i], state, at: new Date().toISOString(), memo }
    const after: Doc = { ...d!, steps }
    /* ── 문서번호는 최종 결재가 끝나야 붙인다 (2026-12-15, 현빈님 결정) ──
       전에는 문서 종류 카드를 누르는 순간 번호가 하나 나갔다. 그래서
       열어만 보고 버린 빈 문서가 번호를 먹고, 대장에는 어디에도 없는
       번호가 구멍으로 남았다. 공문 번호는 나간 문서에 붙는 것이지
       만들다 만 종이에 붙는 것이 아니다.

       번호가 비어 있을 때만 매긴다. 반려됐다 다시 승인돼도 번호는
       처음 것 그대로다 — 같은 문서가 두 번호로 돌아다니면 안 된다. */
    const no =
      !d!.no && docStatus(after) === 'approved'
        ? nextDocNo(allDocs, String(d!.type ?? ''))
        : ''
    if (no) after.no = no
    await patch<Doc>('docs', d!.id, {
      steps,
      ...(no ? { no } : {}),
      updatedAt: new Date().toISOString(),
    })
    setMemo('')
    /* 찍기 전 문서로 알리면 결재선이 한 칸 뒤처져 보인다 — 방금
       승인한 사람이 아직 「대기」로 나간다. */
    tell(after, state === 'rejected' ? 'reject' : 'approve')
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
    if (out) void slackSay(slack, out.kind, out.say, { topic: 'doc' })

    /* 슬랙을 안 쓰는 사람도, 채널을 나간 사람도 있다.
       「나한테 온 것」은 앱 안에도 남아 있어야 한다. */
    const accUids = Object.keys(roles).filter((u) => roles[u] === 'accounting')
    for (const n of docNotifs(after, move, {
      me: me?.name || '누군가',
      allUids: Object.keys(members),
      accountingUids: accUids,
    })) {
      notify(n.to, n.text, after.id)
    }
  }

  /** 결재선을 고친다. 작성중일 때만 부른다.
   *  무엇을 고쳤든 올린 사람은 맨 위로 되돌린다 — 기안 자리는 고르는
   *  자리가 아니다. */
  function setSteps(steps: Step[]) {
    void patch<Doc>('docs', d!.id, {
      steps: drafterFirst(steps, String(d!.drafter ?? '')),
      updatedAt: new Date().toISOString(),
    })
  }

  /* 지급 처리는 「실제로 통장을 열어 송금한 사람」이 누른다.
     승인과 달리 회계 역할과 관리자만이다. */
  const isAcc = roles[uid] === 'accounting' || me?.role === 'admin'
  const ps = payState(d)
  const canPay = st === 'approved' && ps !== 'paid' && isAcc
  const bankName = (b: string) => banks.find((x) => x.id === b)?.name ?? ''

  const docLog = (d.log as DocLog[] | undefined) ?? []
  const coop = coopPick(d, roles)
  /* 결재선은 작성중일 때만 짠다. 결재가 돌기 시작한 뒤에 사람을
     넣거나 빼면, 이미 승인한 사람이 못 본 자리가 생긴다. */
  const lineEditable = st === 'draft' && canEdit
  const drafter = String(d.drafter ?? '')
  /* 작성중에는 올린 사람을 맨 위에 세워 놓고 보여 준다. 슬랙에서 온
     초안은 결재선이 비어 있어 기안 자리까지 골라야 했다 — 그 자리는
     고르는 자리가 아니다. 결재가 돌기 시작한 뒤에는 손대지 않는다. */
  const steps = lineEditable ? drafterFirst(d.steps ?? [], drafter) : (d.steps ?? [])
  /* 맨 위가 올린 사람이면 그 칸은 빼지도 옮기지도 못한다. */
  const headLocked = Boolean(drafter) && steps[0]?.uid === drafter
  const canPick = lineEditable ? pickable(steps, members, lnQ).slice(0, 8) : []

  return (
    <div className="evcols">
      <div className="stack" style={{ minWidth: 0 }}>
        <section className="card">
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            {docKind(d)}
          </div>
          <div style={{ fontSize: 21, fontWeight: 700, margin: '2px 0 10px' }}>
            {cur.title || '(제목 없음)'}
          </div>
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>
            {d.no || '번호 없음'}
            {d.date ? ` · ${d.date}` : ''} · {DOC_STATUS_LABEL[st]}
            {d.drafter ? ` · 기안 ${name(d.drafter)}` : ''}
            {/* 승인이 끝난 지출결의서는 「그래서 돈은 나갔나」가
                상태보다 더 궁금하다. 머리에 같이 붙인다. */}
            {st === 'approved' && d.type === 'expense' ? (
              <span
                className={
                  'pill p-' +
                  (ps === 'paid' ? 'approved' : payLate(d) ? 'rejected' : 'pending')
                }
                style={{ marginLeft: 8 }}
              >
                {PAY_LABEL[ps]}
                {ps === 'sched' ? ' ' + schedOn(d) : ''}
              </span>
            ) : null}
          </div>
        </section>

        <section className="card">
          <h2>{edit && canEdit ? '작성' : '내용'}</h2>
          {edit && canEdit ? (
            <>
              <DocEdit
                doc={cur as Doc}
                events={events}
                onChange={(p) => setDraft({ ...cur, ...p })}
              />
              {/* 긴 서식에서는 맨 아래까지 내려가야 저장할 수 있으면 안 된다.
                  단추 줄은 화면 아래에 붙어 따라온다 — 수빈님 시안 3쪽. */}
              <div className="edbar">
                <Link className="btn" to={paths.doc(d.id)}>
                  취소
                </Link>
                <span className="gap" />
                <button className="btn" disabled={busy} onClick={() => void run(() => save(false))}>
                  임시저장
                </button>
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() => void run(() => save(true))}
                >
                  {/* 「보내기」가 결재를 올리는 단추인 걸 이름만 보고는
                      알 수 없었다. 아래 결재선 칸의 단추와 같은 일을
                      하는데 이름이 달라, 둘 중 뭘 눌러야 하는지도 모른다.
                      여기는 고친 것까지 같이 저장한다는 점만 다르다. */}
                  {st === 'draft' ? '저장하고 결재 올리기' : '저장하고 나가기'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>
                {String(d.bodyText ?? '') || (
                  <span style={{ color: 'var(--faint)' }}>
                    아래 미리보기가 이 문서의 내용입니다.
                  </span>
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

        {/* 영수증·이체확인증은 문서 바로 아래에 붙어 있어야 한다.
            결산과 감사 때 이 한 장으로 끝나야 하기 때문이다. */}
        <Evidence
          doc={d}
          uid={uid}
          isAdmin={me?.role === 'admin'}
          isAccounting={roles[uid] === 'accounting'}
          nameOf={(u) => nameOfWith(members, u)}
        />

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
          {/* 알림을 타고 한 장으로 들어온 사람이 나머지를 하나씩 찾아
              열지 않게. */}
          {d.form === PAYROLL_FORM ? (
            <p className="hint">
              <Link to={paths.acct('payroll', { ym: String(d.ym ?? '') })}>
                이 달 급여 한 번에 처리하기
              </Link>
            </p>
          ) : null}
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
                        ? `승인 · ${ymdhm(s.at)}`
                        : s.state === 'rejected'
                          ? `반려 · ${ymdhm(s.at)}`
                          : /* 아직 안 올린 문서는 아무도 차례가 아니다.
                               「지금 차례」라고 적으면 기다리는 사람이
                               생긴다 — 결재는 시작도 안 했는데. */
                            i === currentStep(d) && st !== 'draft'
                            ? '지금 차례'
                            : '대기'}
                      {s.memo ? ` — ${s.memo}` : ''}
                    </div>
                  </div>
                  {/* 기안 칸은 손댈 수 없다. 뺐다가 다른 사람을 넣으면
                      그 사람이 올린 문서가 되어 버린다. 단추를 흐리게
                      두지 않고 아예 안 보여 준다 — 누를 수 없는 단추는
                      「왜 안 되지」만 남긴다. */}
                  {lineEditable && !(headLocked && i === 0) ? (
                    <span style={{ whiteSpace: 'nowrap' }}>
                      <button
                        className="btn sm"
                        aria-label="위로"
                        disabled={i === 0 || (headLocked && i === 1)}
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
                        /* ── 올리는 길이 둘인데 검사가 한쪽에만 있었다 ──
                           편집 화면의 단추는 빈 칸과 결재선을 보는데 여기는
                           상태만 바꿨다. 그래서 수신도 제목도 금액도 비어
                           있는 공문이 아래 단추로는 그대로 결재를 돌았다.
                           재훈님이 짚은 「0원 정산도 올리기가 됨」과 같은
                           종류가 문서 쪽에도 있었던 것이다. */
                        const miss = missingFields(d!)
                        if (miss.length) {
                          throw new Error(miss.join(' · ') + '을(를) 채워주세요')
                        }
                        /* 화면에 세워 둔 기안 칸을 같이 박는다. 여기만
                           상태를 바꾸고 결재선을 안 건드리면, 슬랙에서 온
                           초안이 결재선 없이 올라간다. */
                        await patch<Doc>('docs', d!.id, {
                          status: 'submitted',
                          steps,
                          updatedAt: new Date().toISOString(),
                        })
                        tell({ ...d!, status: 'submitted', steps }, 'submit')
                      })
                    }
                  >
                    결재 올리기
                  </button>
                </div>
              ) : null}

              {/* ── 작성중 문서는 지울 수 있다 (2026-12-15) ──
                  여태 문서는 지우지도 접지도 못했다. 종류 카드를 눌러
                  열어만 보고 나간 빈 문서가 목록에 영영 쌓였고, 잘못
                  고른 서식도 그대로 남았다. 쌓인 빈 문서는 「이게 진짜
                  올라간 건가」를 매번 다시 묻게 만든다.

                  결재가 돌기 시작한 뒤에는 못 지운다. 한 번이라도 도장이
                  찍힌 문서는 기록이지 종이가 아니다 — 반려된 문서도
                  왜 반려됐는지가 남아야 한다. */}
              <div className="actions" style={{ marginTop: 10 }}>
                {delOn ? (
                  <>
                    <button
                      className="btn danger sm"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await remove('docs', d!.id)
                          nav(paths.docs('mine'))
                        })
                      }
                    >
                      지움
                    </button>{' '}
                    <button className="btn sm" onClick={() => setDelOn(false)}>
                      그만
                    </button>
                  </>
                ) : (
                  <button className="btn sm" onClick={() => setDelOn(true)}>
                    이 문서 지우기
                  </button>
                )}
              </div>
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

          {/* 결재가 도는 중에 고친 내역. 접어 두고, 궁금할 때 연다 —
              정산 화면과 같다. 펼쳐 두면 결재선이 밀려 내려간다. */}
          {docLog.length ? (
            <div style={{ marginTop: 10 }}>
              <button className="btn sm" onClick={() => setShowLog(!showLog)}>
                고친 내역 {docLog.length}번 {showLog ? '▴' : '▾'}
              </button>
              {showLog ? (
                <div className="steps" style={{ marginTop: 8 }}>
                  {docLog.map((g, i) => (
                    <div key={i} className="step">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="t">
                          {ymdhm(g.at)} · {name(g.by)}
                        </div>
                        {g.fields.map((f, j) => (
                          <div key={j} className="m">
                            {f.l} {f.from ? <s>{f.from}</s> : null}{' '}
                            {f.from ? '→ ' : ''}
                            <b>{f.to}</b>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        {/* 돈이 나가는 문서에만 붙인다. 공문에 「지급」 칸이 있으면
            무엇을 기다리는 문서인지 흐려진다. */}
        {d.type === 'expense' ? (
        <section className="card">
          <h2>지급</h2>
          {st !== 'approved' ? (
            <div className="empty" style={{ padding: '20px 8px' }}>
              결재가 끝나면 지급 처리를 할 수 있습니다.
            </div>
          ) : ps === 'paid' ? (
            <div className="note n-info" style={{ margin: 0 }}>
              <b>지급 완료</b> · 이체일 {paidOn(d) || '—'} · 처리{' '}
              {name(String(payOf(d).by ?? ''))}
              {payOf(d).memo ? (
                <>
                  <br />
                  {payOf(d).memo}
                </>
              ) : null}
              {payMsg ? (
                <>
                  <br />
                  {payMsg}
                </>
              ) : null}
            </div>
          ) : !canPay ? (
            <div className="note n-info" style={{ margin: 0 }}>
              승인되었습니다. 지급 처리는 <b>회계 역할</b>을 가진 사람이 합니다.
            </div>
          ) : (
            <>
              {schedOn(d) ? (
                <div
                  className={payLate(d) ? 'note n-bad' : 'note n-info'}
                  style={{ margin: '0 0 12px' }}
                >
                  <b>지급 예정일 {schedOn(d)}</b>
                  {payLate(d)
                    ? ' — 예정일이 지났습니다. 송금했으면 아래에 기록해 주세요.'
                    : ''}{' '}
                  <button
                    className="btn sm"
                    style={{ marginLeft: 8 }}
                    disabled={busy}
                    onClick={() => void run(() => setSched(d!, '', uid))}
                  >
                    예정 지우기
                  </button>
                </div>
              ) : (
                <>
                  <div className="row2" style={{ marginBottom: 12 }}>
                    <div className="field">
                      <label htmlFor="schedOn">지급 예정일</label>
                      <input
                        id="schedOn"
                        type="date"
                        value={sched}
                        onChange={(e) => setSchedOn(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label>&nbsp;</label>
                      <div className="actions" style={{ margin: 0 }}>
                        <button
                          className="btn sm"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await setSched(d!, sched, uid)
                              void slackSay(
                                slack,
                                'due',
                                dueSay(d!, sched, slack, here()),
                                { topic: 'doc' },
                              )
                            })
                          }
                        >
                          예정 잡기
                        </button>
                      </div>
                    </div>
                  </div>
                  <p className="hint" style={{ margin: '-6px 0 12px' }}>
                    언제 주기로 했는지 먼저 잡아두면 대시보드와 슬랙에서 챙길 수
                    있습니다. 바로 송금하셨으면 건너뛰고 아래에 적으세요.
                  </p>
                </>
              )}

              <div className="note n-warn" style={{ margin: '0 0 12px' }}>
                승인되었습니다. <b>실제로 송금한 뒤에</b> 아래를 눌러주세요. 한 번
                기록하면 되돌릴 수 없습니다.
              </div>
              <div className="row2">
                <div className="field">
                  <label htmlFor="payOn">이체일</label>
                  <input
                    id="payOn"
                    type="date"
                    value={payOn}
                    onChange={(e) => setPayOn(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="payMemo">지급 메모 (선택)</label>
                  <input
                    id="payMemo"
                    value={payMemo}
                    placeholder="예: 국민은행 이체"
                    onChange={(e) => setPayMemo(e.target.value)}
                  />
                </div>
              </div>
              {banks.length ? (
                <div className="field">
                  <label htmlFor="payBank">나간 통장</label>
                  <select
                    id="payBank"
                    value={payBank}
                    onChange={(e) => setPayBank(e.target.value)}
                  >
                    <option value="">— 장부에 안 넣음 —</option>
                    {banks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <p className="hint" style={{ margin: '-4px 0 12px' }}>
                통장에 찍힌 날짜입니다. 원천세·지급명세서를 이 날짜로 끊습니다.
              </p>
              <div className="actions">
                {confirmPay ? (
                  <>
                    <span
                      style={{ color: 'var(--bad)', fontSize: 12.5, alignSelf: 'center' }}
                    >
                      {payOn} 에 {won(expTotal(d))} 지급한 것으로 기록합니다
                    </span>
                    <button
                      className="btn danger sm"
                      disabled={busy}
                      onClick={() => void run(doPay)}
                    >
                      확인
                    </button>
                    <button className="btn sm" onClick={() => setConfirmPay(false)}>
                      취소
                    </button>
                  </>
                ) : (
                  <button className="btn primary" onClick={() => setConfirmPay(true)}>
                    지급 완료 처리
                  </button>
                )}
              </div>
            </>
          )}
        </section>
        ) : null}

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

