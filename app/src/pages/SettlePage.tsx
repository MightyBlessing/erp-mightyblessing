/* ─── 행사 정산 ───
   「행사 기본 정보와 팀원별 정산표를 한 화면에서 봅니다」,
   「오른쪽에서 승인자와 참조 대상을 확인」 — 양수빈, 2026-12-04 시안.

   고치는 건 전부 여기 있다. 돈이 걸린 화면이라 두 가지를 지킨다:
   지급이 끝난 정산은 못 고치고, 예산을 넘은 채로는 못 올린다. */

import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useCollection, useDoc } from '../hooks/useCollection'
import { usePeople, useRoles, useMembers, nameOfWith } from '../hooks/useOrg'
import { usePendingEdit } from '../hooks/usePendingEdit'
import { sb } from '../services/client'
import { patch } from '../services/docs'
import { paths } from '../routes/paths'
import { compute, WH_RATE, validDayRate } from '../features/settle/compute'
import { progress, type ApprovalRec } from '../features/settle/progress'
import { confirmListOf } from '../features/settle/confirm'
import { ItemsCard } from '../features/settle/ItemsCard'
import { useIntegrations } from '../services/integrations'
import { roundRecords } from '../features/settle/round'
import { settleLockWhy } from '../features/settle/edit'
import { diffLine, evDiff, moneyHit } from '../features/settle/evdiff'
import { settleSay } from '../features/slack/settle'
import { here, slackSay } from '../features/slack/send'
import { useNotify } from '../hooks/useNotif'
import type { SlackConf } from '../features/slack/conf'
import { ApprovalPanel } from '../features/settle/ApprovalPanel'
import { addRcv, delRcv } from '../features/settle/rcv'
import { canDeleteEvent, deleteEvent } from '../features/settle/event'
import { tableTsv, toClipboard } from '../features/settle/copy'
import { rcvList, rcvTotal, revPlanned, rcvDue } from '../features/acct/evpl'
import { won, today } from '../features/format'
import type { Bank, EventMember, LedgerRow, MbEvent } from '../types/db'

const STATUS_LABEL: Record<string, string> = {
  draft: '작성중',
  submitted: '결재중',
  acct: '회계 승인 대기',
  team: '팀원 확인 대기',
  ceo: '대표 결재 대기',
  approved: '지급 대기',
  paid: '지급완료',
  rejected: '반려',
}

/* ─── 등급 설명은 칸 안에 적는다 (2026-12-11 규정안) ───
   툴팁은 터치에서 안 뜨고, 뜨더라도 입력하는 순간에는 이미 늦다.
   어느 칸에 넣을지 고르는 자리에 기준이 같이 보여야 한다. */
const GRADE_HINT = [
  '전체 일정 또는 업무상 정상 배정 일정 소화',
  '불가피한 일부 일정 참석, 실질적인 업무 수행',
  '부분 참석 인정이 어려운, 일부 보조·정리 업무 기여',
] as const

/** 단가를 칸 머리에 짧게. 150000 → 「15만」, 125000 → 「12.5만」. */
const man = (v: number) => (v >= 10000 ? `${Math.round(v / 1000) / 10}만` : won(v))

/** 정산표 옆 버튼으로 여는 칸. 빈 문자열이면 아무것도 안 열린 것. */
type Panel = '' | 'chain' | 'conf' | 'help'

const UNITS: [number, string][] = [
  [10000, '10,000원'],
  [1000, '1,000원'],
  [1, '1원'],
]

/** 예산을 몇으로 나눴는지. 전원에게 세금이 붙으면 1.033 이다.
 *  끝의 0 은 떼어 낸다 — 「1.0330」은 눈에 걸린다. */
function whDiv(share: number): string {
  const v = (1 + WH_RATE * share).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')
  return v
}

/* ── 한 화면에 쌓여 있던 두 가지 일을 가른다 (2026-12-13 회의) ──
   「행사 회계 정산과 내부 인건비·사례비 전자결재를 분리」.
   행사 손익을 보러 온 사람은 팀원 일급표를 지나쳐 내려가야 했고,
   사례비를 결재하러 온 사람은 매출 표를 지나쳐야 했다. */
type EvTab = 'pay' | 'acct'
const EV_TABS: { k: EvTab; label: string }[] = [
  { k: 'pay', label: '사례비 정산' },
  { k: 'acct', label: '행사 회계' },
]

export function SettlePage() {
  const { id } = useParams<{ id: string }>()
  const nav = useNavigate()
  /* 어느 자리를 보고 있는지 주소에 남긴다 — 링크로 바로 열린다. */
  const [sp, setSp] = useSearchParams()
  const tab: EvTab = sp.get('tab') === 'acct' ? 'acct' : 'pay'
  const { session, me } = useAuth()
  const uid = session?.user.id ?? ''
  const ev = useDoc<MbEvent>('events', id)
  const { rows: banks } = useCollection<Bank>('banks')
  const { byId: ledger } = useCollection<LedgerRow>('ledger')
  const people = usePeople()
  const roles = useRoles()
  const members = useMembers()
  const { rows: apprRows } = useCollection<ApprovalRec & { id: string }>('approvals')
  const integrations = useIntegrations()
  const slack = useDoc<SlackConf>('config', 'slack') ?? {}
  const notify = useNotify()

  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [rcvOpen, setRcvOpen] = useState(false)
  const [rcvDel, setRcvDel] = useState<string | null>(null)
  const [draft, setDraft] = useState({ on: today(), amt: '', bank: '', memo: '' })
  const [askDel, setAskDel] = useState(false)
  const [panel, setPanel] = useState<Panel>('')
  const [copied, setCopied] = useState('')

  /* 치는 동안은 손에 들고 있다가 700ms 뒤에 한 번만 보낸다.
     글자마다 보내면 왕복이 수십 번이고, 엇갈려 도착하면 옛 글자가
     새 글자를 덮어쓴다. */
  const [submitting, setSubmitting] = useState(false)
  const editVersion = id ? sb?.version('events', id) : undefined
  const { pending, edit, flush } = usePendingEdit<MbEvent>(async (part) => {
    /* ── 결재가 돌기 시작한 뒤의 수정은 이력에 남긴다 ──
       확인을 누른 팀원이 본 숫자와 지급되는 숫자가 달라질 수 있다.
       막지는 않는다 — 결재중에 틀린 걸 고치는 건 회계가 할 일이다.
       대신 무엇이 언제 누구 손에 바뀌었는지가 남아야 한다.

       작성중에는 안 쌓는다. 아직 아무도 안 본 숫자라 되짚을 것이
       없고, 글자를 칠 때마다 줄이 늘면 정작 볼 것이 묻힌다. */
    const rows =
      ev && ev.status && ev.status !== 'draft'
        ? evDiff(ev, { ...ev, ...part })
        : []
    const log = rows.length
      ? [
          ...(ev?.log ?? []),
          { at: new Date().toISOString(), by: uid, fields: rows },
        ]
      : undefined

    await patch<MbEvent>('events', id!, {
      ...part,
      ...(log ? { log } : {}),
      updatedAt: new Date().toISOString(),
    }, editVersion).catch((error) => {
      setErr(error.message)
      throw error
    })

    /* ── 도장을 찍은 사람에게는 알려야 한다 ──
       이미 승인하거나 확인한 사람은 「무엇에 찍었는지」가 달라진다.
       옛 erp.html 은 이걸 보냈는데 옮기면서 빠졌다. 기록에만 남기고
       아무도 안 부르면, 바뀐 걸 알려면 들어와서 눌러 봐야 한다. */
    if (rows.length && ev) {
      const signed = [
        ...new Set(
          roundRecords(ev.approvalRound, apprRows.filter(a => a.eventId === ev.id))
            .filter(
              (a) =>
                (a.kind === 'accounting' ||
                  a.kind === 'ceo' ||
                  a.kind === 'confirm'),
            )
            .map((a) => a.uid),
        ),
      ].filter((u) => u && u !== uid)
      if (signed.length) {
        const who = me?.name || '누군가'
        const sub =
          who + ' 님이 결재 중에 고쳤습니다' +
          (moneyHit(rows) ? ' · 회계 검토부터 다시 진행합니다' : '')
        const after = { ...ev, ...part }
        for (const u of signed) {
          void slackSay(
            slack,
            'edit',
            settleSay(after, sub, '바뀐 내용 보기', members[u]?.email ?? '', slack, here()),
            { topic: 'settle' },
          )
        }
        notify(
          signed,
          `${who} 님이 「${ev.name || '행사'} 정산」을 고쳤습니다 — ${diffLine(rows)}${moneyHit(rows) ? ' · 회계 재검토 필요' : ''}`,
        )
      }
    }
  })

  if (!ev) {
    return (
      <div className="card">
        <div className="empty">
          <strong>없는 행사입니다</strong>
          지워졌거나 주소가 잘못됐을 수 있습니다.
          <div style={{ marginTop: 12 }}>
            <Link className="btn" to={paths.settles()}>
              행사 목록으로
            </Link>
          </div>
        </div>
      </div>
    )
  }

  /* 아직 안 보낸 것까지 얹어서 본다. 안 그러면 방금 친 글자가
     700ms 동안 사라졌다가 다시 나타난다. */
  const cur: MbEvent = { ...ev, ...pending }

  const c = compute(cur)
  /* 결재 패널과 똑같이 센다. 두 군데서 따로 세면 한쪽은 「지급완료」인데
     다른 쪽은 아직 고칠 수 있는 상태가 된다. */
  const cl = confirmListOf(cur, people, members, roles)
  const p = progress(cur, {
    roles,
    approvals: apprRows.filter((a) => a.eventId === ev.id),
    confirmUids: cl.uids,
    noAcct: cl.noAcct,
    noAcctNames: cl.noAcctNames,
    skipped: cl.skipped,
  })
  const paid = p.status === 'paid'
  const lockWhy = settleLockWhy(
    { status: p.status, createdBy: cur.createdBy },
    uid,
    { admin: me?.role === 'admin', acc: roles[uid] === 'accounting' },
    nameOfWith(members, cur.createdBy ?? ''),
  )
  const ro = !!lockWhy || submitting

  function changeRate(key: 'rate' | 'rate2' | 'rate3', input: HTMLInputElement) {
    if (input.validity.badInput || !validDayRate(input.value)) {
      setErr('일급은 0원 이상의 정수로 입력해 주세요.')
      return
    }
    setErr('')
    edit({ [key]: input.value === '' ? undefined : Number(input.value) })
  }
  const ms = cur.members ?? []

  function setMember(i: number, part: Partial<EventMember>) {
    const next = [...ms]
    next[i] = { ...next[i], ...part }
    edit({ members: next })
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

  const plan = revPlanned(cur)
  const got = rcvTotal(cur)
  const due = rcvDue(cur)
  const L = rcvList(cur)
  const bankName = (bid?: string) => banks.find((b) => b.id === bid)?.name ?? ''

  /* 「계산 과정」 — 재원이 어떻게 나왔는지 한 줄씩. */
  const chain: [string, string][] = [
    ['행사 잔여액 (세후)', won(c.net)],
    ['× 사례비 배정 비율', `${Math.round(c.ratio * 100)}%`],
    ['사례비 예산 (원천세 포함)', won(c.fundBase)],
    /* 예산은 103.3% 로 잡는다. 3.3% 는 회사가 신고하러 나가는 몫이라
       사람에게 나눠 줄 수 없다. 숨기면 매번 3.3% 씩 예산이 샌다. */
    ['− 원천세 몫 3.3%', '−' + won(c.whBudget)],
    [`− 당일 일급 ${c.workedCount}일`, '−' + won(c.dayTotal)],
    ['준비 사례비 재원', won(c.pool)],
  ]

  async function copyTable() {
    const ok = await toClipboard(tableTsv(ms, c))
    setCopied(ok ? '복사했습니다' : '복사하지 못했습니다 — 표를 직접 끌어서 복사해 주세요')
    setTimeout(() => setCopied(''), 3000)
  }

  return (
    <div>
      {/* ── 수빈님 시안 4쪽의 머리 ──
          행사 이름을 맨 위에 크게 둔다. 지금까지는 입력칸 안에만 있어서,
          화면을 내리면 어느 행사를 보고 있는지가 사라졌다.
          위로 가는 길은 「행사 정산 목록」 한 줄로 두고, 「닫기」를
          오른쪽 끝에 둔다 — 시안대로다. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: 12,
          margin: '0 0 10px',
        }}
      >
        <div style={{ minWidth: 0 }}>
          <Link
            to={paths.settles()}
            style={{ fontSize: 12, color: 'var(--muted)' }}
          >
            행사 정산 목록 ↗
          </Link>
          <div style={{ margin: '1px 0 0', fontSize: 21, fontWeight: 700 }}>
            {cur.name || '(이름 없음)'}
          </div>
        </div>
        <span style={{ flex: 1 }} />
        <Link className="btn sm" to={paths.settles()}>
          닫기
        </Link>
      </div>
      {/* 못 고치는 화면이면 왜 못 고치는지 적는다. 칸이 전부 회색이고
          까닭이 안 적혀 있으면 고장난 줄 안다. */}
      {lockWhy ? (
        <div className="note n-info" style={{ marginBottom: 12, fontSize: 12.5 }}>
          {lockWhy}
        </div>
      ) : null}
      <div className="actions" style={{ marginBottom: 14 }}>
        <span className={`pill p-${p.status}`} style={{ alignSelf: 'center' }}>
          {STATUS_LABEL[p.status] ?? p.status}
        </span>
        <span style={{ flex: 1 }} />
        {/* 작성중인 행사만, 그것도 장부에 오간 돈이 없을 때만 지울 수 있다.
            행사만 지우면 그 돈이 어디에 쓴 것인지 알 수 없게 된다. */}
        {p.status === 'draft' ? (
          askDel ? (
            <>
              <span
                style={{ color: 'var(--bad)', fontSize: 12.5, alignSelf: 'center' }}
              >
                되돌릴 수 없습니다
              </span>
              <button
                className="btn danger sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await deleteEvent(
                      ev!,
                      ledger.values(),
                      apprRows.filter((a) => a.eventId === ev!.id).map((a) => a.id),
                    )
                    nav(paths.settles())
                  }).finally(() => setAskDel(false))
                }
              >
                삭제
              </button>
              <button className="btn sm" onClick={() => setAskDel(false)}>
                취소
              </button>
            </>
          ) : (
            <button
              className="btn danger sm"
              title={canDeleteEvent(ev, ledger.values()) ?? undefined}
              onClick={() => {
                const bad = canDeleteEvent(ev!, ledger.values())
                if (bad) {
                  setErr(bad)
                  return
                }
                setAskDel(true)
              }}
            >
              행사 삭제
            </button>
          )
        ) : null}
      </div>

      {!ro && ev.status === 'submitted' ? (
        <div className="note n-info" style={{ margin: '0 0 14px' }}>
          금액이나 팀원 정보를 수정하면 회계 검토부터 다시 진행합니다.
        </div>
      ) : null}
      {err ? (
        <div className="note n-bad" style={{ margin: '0 0 14px' }}>
          {err}
        </div>
      ) : null}

      <div className="filterbar" style={{ marginBottom: 14 }}>
        {EV_TABS.map((t) => (
          <button
            key={t.k}
            className={'btn sm' + (tab === t.k ? ' primary' : '')}
            onClick={() => {
              const next = new URLSearchParams(sp)
              if (t.k === 'pay') next.delete('tab')
              else next.set('tab', t.k)
              setSp(next, { replace: true })
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className={tab === 'pay' ? 'evcols' : 'stack'}>
        <div className="stack" style={{ minWidth: 0 }}>
          {tab === 'pay' ? (
          <section className="card">
            <h2>행사</h2>
            <div className="field">
              <label htmlFor="evName">행사명</label>
              <input
                id="evName"
                value={cur.name ?? ''}
                disabled={ro}
                onChange={(e) => edit({ name: e.target.value })}
              />
            </div>
            <div className="row2">
              <div className="field">
                <label htmlFor="evOn">일자</label>
                <input
                  id="evOn"
                  type="date"
                  value={cur.on ?? ''}
                  disabled={ro}
                  onChange={(e) => edit({ on: e.target.value })}
                />
              </div>
              <div className="field">
                <label htmlFor="evPlace">장소</label>
                <input
                  id="evPlace"
                  value={cur.place ?? ''}
                  disabled={ro}
                  onChange={(e) => edit({ place: e.target.value })}
                />
              </div>
            </div>
            {integrations?.receipts && <div className="field">
              <label htmlFor="evSlack">슬랙 채널</label>
              <input
                id="evSlack"
                value={cur.slackCh ?? ''}
                disabled={ro}
                placeholder="#campus-worship"
                onChange={(e) => edit({ slackCh: e.target.value })}
              />
              {!ro ? (
                <p className="hint" style={{ margin: '4px 0 0' }}>
                  이 채널에서 <b>/지출</b> 을 치면 이 행사로 달립니다. 비워 두면
                  행사 없이 들어옵니다.
                </p>
              ) : null}
            </div>}

            <div className="field">
              <label>잔여액 산출</label>
              <div className="seg">
                <button
                  type="button"
                  aria-pressed={cur.mode !== 'calc' ? 'true' : 'false'}
                  disabled={ro}
                  onClick={() => edit({ mode: 'direct' })}
                >
                  직접 입력
                </button>
                <button
                  type="button"
                  aria-pressed={cur.mode === 'calc' ? 'true' : 'false'}
                  disabled={ro}
                  onClick={() => edit({ mode: 'calc' })}
                >
                  수입 − 운영비 − 세금
                </button>
              </div>
            </div>

            {cur.mode === 'calc' ? (
              <>
                <div className="row3">
                  <div className="field">
                    <label htmlFor="evRev">행사 수입</label>
                    <input
                      id="evRev"
                      type="number"
                      inputMode="numeric"
                      value={cur.rev ?? ''}
                      disabled={ro}
                      onChange={(e) => edit({ rev: Number(e.target.value) })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="evOpex">운영비 (당일 일급 포함)</label>
                    <input
                      id="evOpex"
                      type="number"
                      inputMode="numeric"
                      value={cur.opex ?? ''}
                      disabled={ro}
                      onChange={(e) => edit({ opex: Number(e.target.value) })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="evTax">세금</label>
                    <input
                      id="evTax"
                      type="number"
                      inputMode="numeric"
                      value={cur.tax ?? ''}
                      disabled={ro}
                      onChange={(e) => edit({ tax: Number(e.target.value) })}
                    />
                  </div>
                </div>
                <p className="hint">
                  당일 일급은 사례비 예산에서 나갑니다. 운영비에 중복으로 넣지
                  마세요.
                </p>
              </>
            ) : (
              <div className="field">
                <label htmlFor="evNet">행사 잔여액 (세후)</label>
                <input
                  id="evNet"
                  type="number"
                  inputMode="numeric"
                  value={cur.net ?? ''}
                  disabled={ro}
                  onChange={(e) => edit({ net: Number(e.target.value) })}
                />
              </div>
            )}
          </section>
          ) : null}

          {tab === 'acct' ? (
          <>
          {/* ── 받은 수입 ── */}
          <section className="card">
            <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1 }}>받은 수입</span>
              {!paid && !rcvOpen ? (
                <button className="btn primary sm" onClick={() => setRcvOpen(true)}>
                  수입 받음
                </button>
              ) : null}
            </h2>

            {L.length ? (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>받은 날</th>
                      <th>내역</th>
                      <th className="num">금액</th>
                      {paid ? null : <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {L.map((r) => (
                      <tr key={r.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{r.on}</td>
                        <td>
                          {r.memo || '수입'}
                          <div
                            style={{
                              fontSize: 12,
                              color: r.bank ? 'var(--muted)' : 'var(--zero)',
                            }}
                          >
                            {r.bank ? bankName(r.bank) : '장부에 안 넣음'}
                          </div>
                        </td>
                        <td className="num">{won(r.amt)}</td>
                        {paid ? null : (
                          <td style={{ width: 110, whiteSpace: 'nowrap' }}>
                            {rcvDel === r.id ? (
                              <>
                                <button
                                  className="btn danger sm"
                                  disabled={busy}
                                  onClick={() =>
                                    void run(async () => {
                                      await flush()
                                      await delRcv(ev!, r.id, ledger)
                                      setRcvDel(null)
                                    })
                                  }
                                >
                                  지움
                                </button>{' '}
                                <button className="btn sm" onClick={() => setRcvDel(null)}>
                                  취소
                                </button>
                              </>
                            ) : (
                              <button
                                className="del"
                                aria-label="삭제"
                                onClick={() => setRcvDel(r.id)}
                              >
                                ×
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                    <tr>
                      <th>합계</th>
                      <th />
                      <th className="num">{won(got)}</th>
                      {paid ? null : <th />}
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty" style={{ padding: '18px 8px' }}>
                아직 들어온 돈이 없습니다.
              </div>
            )}

            {plan ? (
              <div
                className={`note ${due > 0 ? 'n-warn' : due < 0 ? 'n-info' : 'n-ok'}`}
                style={{ margin: '12px 0 0' }}
              >
                {due > 0 ? (
                  <>
                    <b>미수금 {won(due)}</b> — 받기로 한 {won(plan)} 중 {won(got)}{' '}
                    들어왔습니다.
                  </>
                ) : due < 0 ? (
                  <>
                    받기로 한 {won(plan)}보다 {won(-due)} 더 들어왔습니다. 수입
                    금액을 확인해 주세요.
                  </>
                ) : (
                  <>받기로 한 {won(plan)}이 모두 들어왔습니다.</>
                )}
              </div>
            ) : (
              <p className="hint" style={{ marginTop: 10 }}>
                「수입 − 운영비 − 세금」으로 바꾸시면 미수금도 같이 보여드립니다.
              </p>
            )}

            {!paid && rcvOpen ? (
              <div
                style={{
                  borderTop: '1px solid var(--line)',
                  marginTop: 12,
                  paddingTop: 12,
                }}
              >
                <div className="row3">
                  <div className="field">
                    <label htmlFor="rcvOn">받은 날</label>
                    <input
                      id="rcvOn"
                      type="date"
                      value={draft.on}
                      onChange={(e) => setDraft({ ...draft, on: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="rcvAmt">금액</label>
                    <input
                      id="rcvAmt"
                      type="number"
                      inputMode="numeric"
                      value={draft.amt}
                      placeholder={due > 0 ? `남은 ${won(due)}` : undefined}
                      onChange={(e) => setDraft({ ...draft, amt: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="rcvBank">들어온 통장</label>
                    <select
                      id="rcvBank"
                      value={draft.bank}
                      onChange={(e) => setDraft({ ...draft, bank: e.target.value })}
                    >
                      <option value="">
                        {banks.length ? '— 장부에 안 넣음 —' : '통장 없음'}
                      </option>
                      {banks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="rcvMemo">메모</label>
                  <input
                    id="rcvMemo"
                    value={draft.memo}
                    placeholder="예: 계약금 · 잔금"
                    onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
                  />
                </div>
                <div className="actions">
                  <button
                    className="btn primary sm"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await flush()
                        await addRcv(
                          ev!,
                          {
                            on: draft.on,
                            amt: Number(draft.amt),
                            bank: draft.bank,
                            memo: draft.memo,
                          },
                          uid,
                          ledger,
                        )
                        setRcvOpen(false)
                        setDraft({ on: today(), amt: '', bank: '', memo: '' })
                      })
                    }
                  >
                    넣기
                  </button>
                  <button className="btn sm" onClick={() => setRcvOpen(false)}>
                    취소
                  </button>
                </div>
              </div>
            ) : null}
          </section>

          {/* ── 회계 세부내역 ──
              매출·공연비·운영비는 회계 시트에만 있었다. 행사를 맡은
              사람이 자기 행사 숫자를 넣을 자리가 행사 안에 없었다. */}
          <ItemsCard ev={cur} ro={ro} />
          </>
          ) : null}

          {/* ── 정산표 ── */}
          {tab === 'pay' ? (
          <section className="card">
            {/* ── 수빈님 시안 4쪽: 정산표 옆에 「계산 과정 · 계산 설정 ·
                작성 안내」 ──
                「복잡한 내용은 필요할 때 따로 열어볼 수 있게」. 한 행사에
                한 번 정하고 다시 안 보는 값과, 한 번 읽으면 되는 안내가
                정산표보다 위에 앉아 있었다. 치우되 지금 기준값은 버튼
                옆에 적는다 — 열지 않고도 확인은 돼야 한다.

                편 상태를 주소에 두지 않는 이유: 이건 화면을 보는 사람의
                손버릇이지 그 화면이 무엇인가가 아니다. 남에게 보낼
                주소에 들어갈 것이 아니다. */}
            <h2
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                marginBottom: 14,
              }}
            >
              정산표
              <span style={{ flex: 1 }} />
              <span
                style={{ fontWeight: 400, fontSize: 12.5, color: 'var(--muted)' }}
              >
                일급 {won(c.rate)}/{won(c.rate2)}/{won(c.rate3)} ·{' '}
                {Math.round(c.ratio * 100)}%
              </span>
              {(
                [
                  ['chain', '계산 과정'],
                  ['conf', '계산 설정'],
                  ['help', '작성 안내'],
                ] as [Panel, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  className="btn sm"
                  aria-pressed={panel === k ? 'true' : 'false'}
                  onClick={() => setPanel((v) => (v === k ? '' : k))}
                >
                  {label}
                </button>
              ))}
            </h2>

            {panel === 'conf' ? (
              <div className="foldpanel">
            {/* ── 일급 세 단계 ──
                값을 코드에 박지 않고 여기 둔다. 재훈님이 12만 원 구간을
                두자는 의견을 냈고 규정안에도 「추가 검토 사항」으로 남아
                있다. 숫자가 바뀌어도 이 칸만 고치면 된다. */}
            <div className="row3">
              <div className="field">
                <label htmlFor="evRate">정상 참석 일급</label>
                <input
                  id="evRate"
                  type="number"
                  inputMode="numeric"
                  placeholder="150000"
                  value={cur.rate ?? ''}
                  disabled={ro}
                  min={0}
                  onChange={(e) => changeRate('rate', e.currentTarget)}
                />
                <span style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3, lineHeight: 1.4 }}>{GRADE_HINT[0]}</span>
              </div>
              <div className="field">
                <label htmlFor="evRate2">부분 참석 일급</label>
                <input
                  id="evRate2"
                  type="number"
                  inputMode="numeric"
                  placeholder="100000"
                  value={cur.rate2 ?? ''}
                  disabled={ro}
                  min={0}
                  onChange={(e) => changeRate('rate2', e.currentTarget)}
                />
                <span style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3, lineHeight: 1.4 }}>{GRADE_HINT[1]}</span>
              </div>
              <div className="field">
                <label htmlFor="evRate3">예외적 지원 일급</label>
                <input
                  id="evRate3"
                  type="number"
                  inputMode="numeric"
                  placeholder="50000"
                  value={cur.rate3 ?? ''}
                  disabled={ro}
                  min={0}
                  onChange={(e) => changeRate('rate3', e.currentTarget)}
                />
                <span style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3, lineHeight: 1.4 }}>{GRADE_HINT[2]}</span>
              </div>
            </div>
            <p style={{ fontSize: 11, color: 'var(--muted)', marginTop: 3, lineHeight: 1.4 }}>
              단순 방문(숙박 목적 방문 등, 실질적 업무 참여 없음)은 0원입니다 — 어느
              칸에도 넣지 않습니다.
            </p>
            <div className="row2">
              <div className="field">
                <label htmlFor="evRatio">배정 비율 (%)</label>
                <input
                  id="evRatio"
                  type="number"
                  inputMode="numeric"
                  value={cur.ratio ?? ''}
                  disabled={ro}
                  onChange={(e) => edit({ ratio: Number(e.target.value) })}
                />
              </div>
            </div>
            <div className="row2">
              <div className="field">
                <label htmlFor="evCap">준비 사례비 1인 상한</label>
                <input
                  id="evCap"
                  type="number"
                  inputMode="numeric"
                  value={cur.cap ?? ''}
                  disabled={ro}
                  onChange={(e) => edit({ cap: Number(e.target.value) })}
                />
              </div>
              <div className="field">
                <label htmlFor="evUnit">배분 단위 (내림)</label>
                <select
                  id="evUnit"
                  value={String(cur.unit ?? 10000)}
                  disabled={ro}
                  onChange={(e) => edit({ unit: Number(e.target.value) })}
                >
                  {UNITS.map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="hint" style={{ margin: '-4px 0 0' }}>
              여기 값들은 <b>예산을 가늠하는 기준</b>입니다. 준비 사례비는
              정산표에서 사람마다 직접 적습니다.
            </p>
              </div>
            ) : null}

            {panel === 'chain' ? (
              <div className="foldpanel">
            <div className="chain">
              {chain.map(([lab, v], i) => (
                <div key={lab} className={i === chain.length - 1 ? 'tot' : undefined}>
                  <span className="lab">{lab}</span>
                  <span>{v}</span>
                </div>
              ))}
            </div>
              </div>
            ) : null}

            {panel === 'help' ? (
              <div className="foldpanel">
                <p className="hint" style={{ margin: 0 }}>
                  한 일은 <b>직접 적습니다</b>. 그걸 보고{' '}
                  <b>준비 사례비도 직접 적습니다</b> — 자동으로 계산하지 않습니다.
                  <br />
                  <b>당일 일급</b>도 사례비 예산에서 나갑니다. 참가일수를 고르면
                  더해집니다.
                  <br />
                  합이 <b>재원을 넘으면</b> 모두 같은 비율로 줄여서 지급합니다 —
                  적은 금액 밑에 실제 금액이 <b>→</b> 로 나옵니다.
                  <br />
                  사례비는 <b>3.3%를 떼지 않고 적은 그대로 드립니다</b>. 원천세는
                  기관이 부담해서 다음 달에 신고합니다 — 그래서 예산을 103.3%로
                  잡습니다.
                  <br />
                  <b>원천세</b> 칸은 켜 두는 게 기본입니다. 계산서를 끊는
                  사업자처럼 세금이 안 붙는 사람만 끄면 됩니다 — 끈 사람은
                  지급명세서에서 빠지고, 예산의 3.3% 도 그 몫만큼 안 잡습니다.
                </p>
              </div>
            ) : null}

            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>팀원</th>
                    <th>사전 준비 및 실제 기여</th>
                    <th>공연 당일 역할</th>
                    {/* 2026-12-11 규정안: 하루마다 등급이 다르다.
                        셋업일과 당일을 각각 세기 때문에 한 사람이
                        정상 1일 + 부분 1일 인 경우가 흔하다. */}
                    {(
                      [
                        ['정상', c.rate],
                        ['부분', c.rate2],
                        ['예외', c.rate3],
                      ] as const
                    ).map(([label, rate], gi) => (
                      <th
                        key={label}
                        style={{ textAlign: 'center' }}
                        title={`${label === '예외' ? '예외적 지원' : label + ' 참석'} · ${won(rate)}\n${GRADE_HINT[gi]}`}
                      >
                        {label}
                        <br />
                        일수
                        <br />
                        <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--muted)' }}>
                          {man(rate)}
                        </span>
                      </th>
                    ))}
                    <th
                      style={{ textAlign: 'center' }}
                      title="켜 두는 게 기본입니다. 계산서를 끊는 사업자처럼 세금이 안 붙는 사람만 끕니다."
                    >
                      원천세
                    </th>
                    <th className="num">당일 일급</th>
                    <th className="num">준비 사례비</th>
                    <th className="num">지급액</th>
                    {ro ? null : <th />}
                  </tr>
                </thead>
                <tbody>
                  {ms.map((m, i) => {
                    const day = c.dayPay[i]
                    const prep = c.alloc[i]
                    const pay = day + prep
                    return (
                      <tr key={i} className={pay === 0 ? 'off' : undefined}>
                        <td>
                          <input
                            list="plist"
                            value={m.n ?? ''}
                            disabled={ro}
                            autoComplete="off"
                            placeholder="이름 고르기"
                            title={
                              m.pid
                                ? `명부: ${people[m.pid]?.name ?? ''}`
                                : '명부에 없는 이름입니다'
                            }
                            style={{
                              width: 96,
                              padding: '4px 6px',
                              ...(m.pid ? {} : { borderColor: 'var(--warn)' }),
                            }}
                            onChange={(e) => {
                              /* 이름을 명부에서 고르면 pid 를 같이 단다.
                                 「김민수」와 「김민수 」가 다른 사람이 되면
                                 한 사람에게 나간 돈을 합쳐 신고할 수 없다. */
                              const v = e.target.value
                              const hit = Object.entries(people).find(
                                ([, pp]) => pp.name === v.trim(),
                              )
                              setMember(i, { n: v, pid: hit ? hit[0] : undefined })
                            }}
                          />
                        </td>
                        <td>
                          <textarea
                            rows={2}
                            value={m.p ?? ''}
                            disabled={ro}
                            placeholder="한 일을 적어주세요"
                            style={{
                              width: '100%',
                              minWidth: 170,
                              padding: '5px 7px',
                              fontSize: 12.5,
                            }}
                            onChange={(e) => setMember(i, { p: e.target.value })}
                          />
                        </td>
                        <td>
                          <textarea
                            rows={2}
                            value={m.r ?? ''}
                            disabled={ro}
                            placeholder="한 일을 적어주세요"
                            style={{
                              width: '100%',
                              minWidth: 170,
                              padding: '5px 7px',
                              fontSize: 12.5,
                            }}
                            onChange={(e) => setMember(i, { r: e.target.value })}
                          />
                        </td>
                        {(['days', 'd2', 'd3'] as const).map((k, gi) => (
                          <td key={k} style={{ textAlign: 'center' }}>
                            <select
                              className="dsel"
                              value={c.dayGrades[i][gi]}
                              disabled={ro}
                              onChange={(e) =>
                                setMember(i, { [k]: Number(e.target.value) })
                              }
                            >
                              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                                <option key={n} value={n}>
                                  {n}
                                </option>
                              ))}
                            </select>
                          </td>
                        ))}
                        {/* 원천세는 붙는 쪽이 기본이라 끄는 쪽만 적어 둔다.
                            그래야 지금까지 넣은 정산이 그대로 계산된다. */}
                        <td style={{ textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={c.wh[i]}
                            disabled={ro}
                            aria-label="원천세"
                            title={
                              c.wh[i]
                                ? '3.3% 를 신고합니다'
                                : '세금이 안 붙습니다 — 지급명세서에서 빠집니다'
                            }
                            onChange={(e) =>
                              setMember(i, { nowh: e.target.checked ? undefined : true })
                            }
                          />
                        </td>
                        <td className="num">{day ? day.toLocaleString('ko-KR') : '—'}</td>
                        <td className={c.capped[i] ? 'num capped' : 'num'}>
                          {ro ? (
                            prep ? (
                              prep.toLocaleString('ko-KR')
                            ) : (
                              '—'
                            )
                          ) : (
                            <>
                              <input
                                className="fixin"
                                type="number"
                                min={0}
                                step={10000}
                                value={c.fixed[i] === null ? '' : String(c.fixed[i])}
                                placeholder="0"
                                onChange={(e) =>
                                  setMember(i, {
                                    fix:
                                      e.target.value === ''
                                        ? undefined
                                        : Number(e.target.value),
                                  })
                                }
                              />
                              {/* 예산에 맞춰 줄었으면 실제로 나갈 금액을 밑에 적는다.
                                  적은 숫자만 보이면 그 금액이 나가는 줄 안다. */}
                              {c.scaled && c.want[i] ? (
                                <div
                                  className="cuttag"
                                  title="예산에 맞춰 모두 같은 비율로 줄였습니다"
                                >
                                  → {c.alloc[i].toLocaleString('ko-KR')}
                                </div>
                              ) : null}
                            </>
                          )}
                        </td>
                        <td className="num pay">{pay.toLocaleString('ko-KR')}</td>
                        {ro ? null : (
                          <td>
                            <button
                              className="del"
                              aria-label="삭제"
                              onClick={() =>
                                edit({ members: ms.filter((_, k) => k !== i) })
                              }
                            >
                              ×
                            </button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    {/* 팀원·사전준비·당일역할·정상·부분·예외·원천세 일곱 칸 */}
                    <td colSpan={7}>합계 · 참가 {c.workedCount}일</td>
                    <td className="num">{c.dayTotal.toLocaleString('ko-KR')}</td>
                    <td className="num">{c.prepTotal.toLocaleString('ko-KR')}</td>
                    <td className="num">{c.payTotal.toLocaleString('ko-KR')}</td>
                    {ro ? null : <td />}
                  </tr>
                </tfoot>
              </table>
            </div>
            <datalist id="plist">
              {Object.values(people).map((pp) => (
                <option key={pp.name} value={pp.name} />
              ))}
            </datalist>

            <div className="actions" style={{ marginTop: 14 }}>
              {ro ? null : (
                <button
                  className="btn"
                  onClick={() => edit({ members: [...ms, { n: '', days: 0 }] })}
                >
                  + 팀원 추가
                </button>
              )}
              {/* 시안 4쪽의 「표 복사」. 공문과 메일에 이 표를 그대로
                  옮겨 적다가 숫자가 어긋나는 일이 있었다. 탭으로 나눠
                  두면 한글·엑셀에 붙일 때 칸이 그대로 선다. */}
              <button className="btn" onClick={() => void copyTable()}>
                표 복사
              </button>
              {copied ? (
                <span
                  style={{ alignSelf: 'center', fontSize: 12.5, color: 'var(--muted)' }}
                >
                  {copied}
                </span>
              ) : null}
            </div>

            <div className="base">
              {(
                [
                  ['정산 기준액', won(c.net)],
                  ['사례비 배정 비율', `${Math.round(c.ratio * 100)}%`],
                  ['사례비 예산 (원천세 포함)', won(c.fundBase)],
                  /* 나누는 수를 글로 박아 두면 안 된다. 원천세를 끈 사람이
                     있으면 1.033 이 아니라 그 사람 몫만큼 작아진다 —
                     화면 숫자와 괄호 안의 설명이 어긋난다. */
                  [`지급 가능액 (예산 ÷ ${whDiv(c.whShare)})`, won(c.payBudget)],
                  [
                    '일급 (정상 · 부분 · 예외)',
                    `${won(c.rate)} · ${won(c.rate2)} · ${won(c.rate3)}`,
                  ],
                  /* 일급 합계를 안 보여주면 「예산 − 준비 사례비」만 눈에
                     남아 잔액이 남는 것처럼 보인다. 실제로는 일급이 먼저 나갔다. */
                  [`당일 일급 지급 (${c.workedCount}일)`, won(c.dayTotal)],
                  ['준비 사례비 지급', won(c.prepTotal)],
                  /* 회사가 따로 신고하지만 이 행사가 쓴 돈이다. */
                  ['원천세 3.3% (회사 신고)', won(c.whTotal)],
                  ['행사가 쓴 인건비 합계', won(c.costTotal)],
                ] as [string, string][]
              ).map(([lab, v]) => (
                <div key={lab}>
                  <span className="lab">{lab}</span>
                  <span>{v}</span>
                </div>
              ))}
              <div className="fin">
                <span>지급 후 잔액 (운영통장 이월)</span>
                <span>{won(c.leftover)}</span>
              </div>
            </div>

            <SettleNote c={c} />
          </section>
          ) : null}
        </div>

        {tab === 'pay' ? (
          <aside className="stack evside">
            <ApprovalPanel ev={cur} flush={flush} setSubmitting={setSubmitting} />
          </aside>
        ) : null}
      </div>
    </div>
  )
}

/* ── 지금 이 정산이 어떤 상태인지 한마디 ──
   예전에 여기 「예산을 넘었습니다 — 상신할 수 없습니다」 가지가 하나 더
   있었다. compute() 의 over 를 보고 있었는데, over 는 축소를 거친 뒤 값을
   비교하므로 구조상 참이 될 수 없다 (무작위 30만 건에서 0건, 2026-12-10).
   한 번도 뜬 적이 없고, 떴더라도 틀린 말이었다 — 넘어도 상신은 된다.
   예산을 넘었을 때 실제로 뜨는 것은 바로 위 scaled 안내다. */
function SettleNote({ c }: { c: ReturnType<typeof compute> }) {
  if (c.scaled) {
    return (
      <div className="note n-warn">
        <b>
          예산에 맞춰 모두 {(100 - c.scale * 100).toFixed(1).replace(/\.0$/, '')}%씩
          줄였습니다.
        </b>{' '}
        적으신 합이 {won(c.wantTotal)}인데 재원은 {won(c.pool)}이라{' '}
        {won(c.wantTotal - c.pool)}이 넘습니다. 누구 하나를 깎지 않고{' '}
        <b>같은 비율로</b> 줄였고, 실제로 나갈 금액은 적으신 금액 밑에 <b>→</b> 로
        적어 뒀습니다. 그대로 두셔도 되고, 금액을 줄이거나 계산 설정의{' '}
        <b>배정 비율</b>을 고치셔도 됩니다.
      </div>
    )
  }
  if (c.anyCap) {
    return (
      <div className="note n-info">
        1인 상한 {won(c.cap)}을 넘긴 사람이 있습니다. 상한은 기준일 뿐이라 막지
        않습니다.
      </div>
    )
  }
  if (c.net <= 0) {
    return (
      <div className="note n-warn">
        잔여액이 0 이하라 사례비 예산이 잡히지 않습니다. 지급 여부를 따로 정해야
        합니다.
      </div>
    )
  }
  /* 넘은 금액을 말해 준다. 「다 썼습니다」까지만 말하면 꼭 맞게 쓴 것과
     한참 넘긴 것이 같은 문장으로 나온다 — 재원도 0, 잔액도 0 이라
     숫자로도 구별이 안 된다. 실제로는 적자다. */
  if (c.dayOver > 0) {
    return (
      <div className="note n-bad">
        당일 일급이 사례비 예산보다 <b>{won(c.dayOver)}</b> 많습니다. 준비
        사례비는 한 푼도 못 나가고, 그만큼 적자입니다 — 화면의 잔액 0원은
        맞아떨어진 것이 아니라 잘린 숫자입니다.
      </div>
    )
  }
  if (c.pool === 0 && c.net > 0) {
    return (
      <div className="note n-warn">
        준비 사례비 재원이 0원입니다. 당일 일급이 사례비 예산을 꼭 맞게 썼습니다.
      </div>
    )
  }
  return null
}
