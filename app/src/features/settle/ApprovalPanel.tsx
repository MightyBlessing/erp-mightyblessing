import { useState } from 'react'
import { Link } from 'react-router-dom'
import { paths } from '../../routes/paths'
import { getSnapshot } from '../../services/docs'
import { useAuth } from '../../services/auth'
import { useCollection } from '../../hooks/useCollection'
import { useRoles, useMembers, usePeople, nameOfWith } from '../../hooks/useOrg'
import { useNotify } from '../../hooks/useNotif'
import { progress, evTurn, type ApprovalRec } from './progress'
import { confirmListOf } from './confirm'
import {
  addNote,
  logApproval,
  markPaid,
  fixLedger,
  ledIdBySrc,
  whTotalOf,
  submitSettle,
  rejectSettle,
} from './actions'
import { paidSay, settleSay } from '../slack/settle'
import { here, slackSay } from '../slack/send'
import { useDoc } from '../../hooks/useCollection'
import type { SlackConf } from '../slack/conf'
import { compute } from './compute'
import { sameMoney, clashFrom } from '../acct/import'
import { settleEditable } from './edit'
import { won, today, ymdhm } from '../format'
import type { MbEvent, LedgerRow, Bank } from '../../types/db'

/** 예산을 넘어 줄었을 때 올리기 직전에 묻는 말.
 *  적은 금액과 실제로 나갈 금액을 나란히 보여준다 — 둘이 다르다는 게
 *  요점이지, 몇 퍼센트인지가 요점이 아니다. */
function scaleAsk(c: ReturnType<typeof compute>): string {
  const pct = (100 - c.scale * 100).toFixed(1).replace(/\.0$/, '')
  return [
    `예산을 ${won(c.wantTotal - c.pool)} 넘어서 모두 ${pct}%씩 줄어든 금액으로 올라갑니다.`,
    '',
    `적으신 합    ${won(c.wantTotal)}`,
    `실제 지급    ${won(c.prepTotal)}`,
    '',
    '이대로 올릴까요?',
  ].join('\n')
}

/** 팀원 확인이 덜 끝났는데 대표가 최종결재하려 할 때 묻는 말.
 *  순서를 건너뛰는 것이므로 사유를 받고, 그 사유는 결재 기록에 남는다. */
function skipAsk(miss: string[], left: number): string {
  return [
    '아직 자기 금액을 확인하지 않은 사람이 있습니다.',
    '',
    `미확인      ${miss.join(', ')}`,
    `과반까지    ${left}명`,
    '',
    '그래도 지금 최종결재하시려면 사유를 적어주세요.',
    '적으신 사유는 결재 기록에 그대로 남습니다.',
  ].join('\n')
}

export function ApprovalPanel({ ev, flush, setSubmitting }: {
  ev: MbEvent
  flush: () => Promise<void>
  setSubmitting: (value: boolean) => void
}) {
  const { session, me } = useAuth()
  const uid = session?.user.id ?? ''
  const roles = useRoles()
  const members = useMembers()
  const people = usePeople()
  const { rows: apprRows } = useCollection<ApprovalRec & { id: string }>('approvals')
  const { byId: ledger } = useCollection<LedgerRow>('ledger')
  const { rows: banks } = useCollection<Bank>('banks')
  const slack = useDoc<SlackConf>('config', 'slack') ?? {}
  const notify = useNotify()

  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [payOn, setPayOn] = useState(today())
  const [payBank, setPayBank] = useState('')
  const [fixBank, setFixBank] = useState('')
  /* 지급일이 비어 있는 지난 정산은 여기서 이체일을 받는다. */
  const [fixOn, setFixOn] = useState('')
  const [nudged, setNudged] = useState('')
  /* 결재에 올라간 정산을 못 고치는 사람도 할 말은 있다. */
  const [note, setNote] = useState('')
  const [showLog, setShowLog] = useState(false)

  const mine = apprRows.filter((a) => a.eventId === ev.id)
  const evLog = ev.log ?? []
  const cl = confirmListOf(ev, people, members, roles)
  const confirmUids = cl.uids
  const p = progress(ev, {
    roles,
    approvals: mine,
    confirmUids,
    noAcct: cl.noAcct,
    noAcctNames: cl.noAcctNames,
    skipped: cl.skipped,
  })
  const c = compute(ev)

  const myRole = roles[uid]
  /* ── 도장을 찍는 것과 돈을 보내는 것은 다르다 ──
     progress() 는 「회계 역할을 가진 사람」만 세기 때문에, 관리자가
     회계 승인을 눌러도 아무것도 안 움직인다. 눌러지는데 안 움직이는
     단추는 누른 사람을 「했다」고 믿게 만든다 — 결재가 멈춘 줄도
     모르고 며칠이 간다. 옛 erp.html 도 도장은 역할로만 열었다.

     지급과 장부 손질은 관리자도 할 수 있다. 그건 세는 자리가 아니라
     실제로 돈을 보내는 자리다 (옛 앱도 canEdit 을 같이 봤다). */
  const isAcc = myRole === 'accounting'
  const isCeo = myRole === 'ceo'
  const canPay = isAcc || me?.role === 'admin'
  const iConfirm = confirmUids.includes(uid)
  const didAcc = p.okAcc.includes(uid)
  const didConf = p.okConf.includes(uid)

  const name = (u: string) => nameOfWith(members, u) || '이름 없음'

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setErr('')
    try {
      if (ev.status === 'submitted') {
        await flush()
        const current = getSnapshot<MbEvent>('events').byId.get(ev.id)
        if (current?.status !== ev.status || current.approvalRound !== ev.approvalRound)
          throw new Error('정산이 변경되었습니다. 최신 내용을 확인하고 다시 진행해 주세요.')
      }
      await fn()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  /* ━━━ 정산도 결재다 ━━━
     문서에는 알림이 붙어 있었는데 정산에는 없었다. 상신을 해 놓고도
     아무한테도 안 가서, 올린 사람은 올렸다고 생각하고 받을 사람은
     모르는 채로 며칠이 흘렀다.

     여러 명이면 각자에게 한 통씩 간다. 결재는 당사자 일이라 채널에
     다 뿌리면 남의 일이 흘러가다 자기 차례도 같이 흘려보낸다. */
  /* ── 슬랙만으로는 모자라다 ──
     슬랙을 안 쓰는 사람도 있고 채널을 나간 사람도 있다. notif.ts 가
     앱 안 알림을 두고 있는 까닭이 그것인데, 정산 쪽은 한 번도 그걸
     부르지 않고 슬랙으로만 보내고 있었다 — 문서(DocPage)만 쓰고
     있었다. 슬랙을 못 보면 ERP 에 들어와도 알 길이 없었다. */
  function tell(kind: 'ask' | 'ok' | 'no', uids: string[], sub: string, cta: string) {
    const to = uids.filter(Boolean)
    if (to.length) notify(to, `「${ev.name || '행사'} 정산」 ${sub}`, '', { v: 'settle', uid: ev.id })
    /* 보낼 사람을 못 찾았다고 입을 다물면 안 된다. 그때는 채널로 간다
       — 조용히 사라지는 것보다 낫다. */
    const mails = to.length ? to.map((u) => members[u]?.email ?? '') : ['']
    for (const mail of mails) {
      void slackSay(slack, kind, settleSay(ev, sub, cta, mail, slack, here()), {
        topic: 'settle',
      })
    }
  }

  const meName = me?.name || ''
  const drafter = nameOfWith(members, ev.createdBy ?? '') || '—'

  /* 의견은 고칠 수 있는 사람에게 간다 — 올린 사람과 회계.
     아무에게도 안 가면 적어 두고 기다리기만 하는 꼴이 된다. */
  async function sayNote() {
    const text = note.trim()
    if (!text) return
    await run(async () => {
      await addNote(ev.id, uid, text)
      const to = [...new Set([ev.createdBy ?? '', ...p.acc])].filter(
        (u) => u && u !== uid,
      )
      tell(
        'ask',
        to,
        `${meName || '누군가'} 님이 의견을 남겼습니다 — ${text}`,
        '정산 보러 가기',
      )
      setNote('')
      setNudged('의견을 남겼습니다')
      setTimeout(() => setNudged(''), 3000)
    })
  }
  // 저장 응답의 서버 시각과 회차를 사용한다. 이미 저장된 승인을 중복 집계하지 않는다.
  const savedApprovals = () =>
    getSnapshot<ApprovalRec>('approvals').rows.filter(a => a.eventId === ev.id)

  /** 지금 이 정산이 누구 손에 있는가. 독촉이 이 답을 보고 간다. */
  const turn = evTurn(ev, { roles, approvals: mine, confirmUids }) ?? []
  const submitted = ev.status === 'submitted' || ev.status === 'paid'

  const inLedger = Boolean(ledIdBySrc(ledger, `ev:${ev.id}`))
  /* 장부에 이미 같은 돈이 있나. 시트를 먼저 가져왔으면 있다. */
  const dup =
    ev.status === 'paid' && !inLedger
      ? sameMoney(
          ledger.values(),
          { on: String(ev.paidOn ?? ''), dir: 'out', amt: c.payTotal },
          `ev:${ev.id}`,
        )
      : []
  const sortedBanks = [...banks].sort((a, b) =>
    (a.name ?? '').localeCompare(b.name ?? ''),
  )

  return (
    <section className="card">
      <h2>결재</h2>

      {/* ━━━ 결재 순서 (2026-12-10, 현빈님) ━━━
             결재 올리기 → 회계 2명 검토 → 팀원 확인 → 대표 최종결재
          여기서 끝이다. 지급은 결재가 아니라 결재가 끝난 뒤에 돈을
          보내는 일이라, 번호를 붙이지 않고 단계 줄 밖에 뒀다. */}
      <div className="steps">
        <Step n={1} state={submitted ? 'done' : 'now'} title="결재 올리기">
          {!submitted
            ? '아직 결재에 올리지 않았습니다'
            : drafter !== '—'
              ? `${drafter} 님이 올렸습니다`
              : '결재에 올라왔습니다'}
        </Step>

        <Step
          n={2}
          state={p.accDone ? 'done' : submitted ? 'now' : ''}
          title="회계 검토"
        >
          {p.acc.length
            ? `회계 ${p.acc.length}명 전원 · ${p.okAcc.length}/${p.accNeed}`
            : '회계 담당자가 없습니다'}
          {p.okAcc.length ? ` — ${p.okAcc.map(name).join(', ')}` : ''}
        </Step>

        <Step
          n={3}
          state={p.confirmDone ? 'done' : p.accDone ? 'now' : ''}
          title="팀원 확인"
        >
          {p.need.length
            ? `${p.okConf.length}/${p.need.length} · 과반 ${p.confirmNeed}명이면 넘어갑니다`
            : '계정이 연결된 사람이 없습니다'}
          {p.missConf.length ? ` — 아직 ${p.missConf.map(name).join(', ')}` : ''}
          {/* 몇 명인지만 적으면 어느 줄을 고쳐야 하는지 알 수가 없어
              정산표를 한 줄씩 짚어 가며 찾게 된다. 이름을 적는다. */}
          {p.noAcct
            ? ` · 계정 없는 분 ${p.noAcct}명 (${p.noAcctNames.join(', ')})`
            : ''}
          {/* 「계정이 없다」만 적어 두면 어디서 고치는지를 모른다.
              고치는 자리로 보내 준다. */}
          {p.noAcct ? (
            <>
              {' '}
              <Link to={paths.people()} style={{ textDecoration: 'underline' }}>
                명부에서 잇기
              </Link>
            </>
          ) : null}
          {/* 왜 두 명이 빠졌는지 적어 두지 않으면, 명단은 다섯인데
              확인 대상은 셋인 게 빠뜨린 것처럼 보인다. */}
          {p.skipped ? ` · 회계·대표 ${p.skipped}명은 결재에서 봅니다` : ''}
        </Step>

        <Step
          n={4}
          state={p.ceoDone ? 'done' : p.confirmDone ? 'now' : ''}
          title="대표 최종결재"
        >
          {p.ceoDone
            ? '끝났습니다'
            : p.accDone
              ? '팀원 확인이 끝나면 열립니다'
              : '회계 검토가 끝나면 열립니다'}
        </Step>
      </div>

      {/* 결재는 위에서 끝난다. 아래는 돈이 실제로 나가는 자리다. */}
      <div className="note n-info" style={{ marginTop: 10, fontSize: 12.5 }}>
        {ev.status === 'paid'
          ? `지급 완료 · ${ev.paidOn ?? '—'} 이체 · ${won(c.payTotal)}`
          : p.ceoDone
            ? `결재가 끝났습니다 · ${won(c.payTotal)} 지급이 남았습니다`
            : `결재가 끝나면 ${won(c.payTotal)}을 지급합니다`}
      </div>

      <div className="acts" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
        {/* 새 앱에는 이 단추가 없어서, 작성중인 정산을 올릴 방법이
            아예 없었다.

            예산을 넘어도 올라간다 — 넘은 만큼 모두 같은 비율로 줄인다는
            게 정해 둔 규칙이다. 다만 줄었다는 걸 모르고 올리면 적은
            금액과 실제로 나가는 금액이 다른 채로 결재가 돈다. 계산
            카드에 안내가 뜨지만 그건 화면 왼쪽이고 이 단추는 오른쪽이라,
            스크롤을 내린 사람은 못 본 채로 누른다. 그래서 여기서 한 번
            더 묻는다. */}
        {/* 「적은 사람만 기안한다」. 작성중인 정산을 아무나 올리면,
            적은 사람이 아직 손보는 중인 숫자가 결재로 넘어간다. */}
        {ev.status !== 'submitted' &&
        ev.status !== 'paid' &&
        settleEditable(ev, uid, { admin: me?.role === 'admin', acc: isAcc }) ? (
          <button
            className="btn primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                /* ── 빈 정산은 올리기 전에 거른다 (2026-12-15) ──
                   금액이 0원인 정산도 그대로 올라갔다. 받을 사람이
                   없는데 결재선이 돌고 대표 최종결재까지 가서, 맨 끝에
                   가서야 지급할 게 없다는 걸 알게 된다. 그동안 회계와
                   팀원 열 명이 차례로 불려 다닌다. */
                if (c.payTotal <= 0) {
                  throw new Error(
                    '지급할 금액이 0원입니다. 팀원과 금액을 먼저 채워주세요.',
                  )
                }
                if (c.scaled && !window.confirm(scaleAsk(c))) return
                setSubmitting(true)
                try {
                  await flush()
                  await submitSettle(ev, uid)
                } finally {
                  setSubmitting(false)
                }
                tell(
                  'ask',
                  p.acc,
                  (drafter !== '—' ? drafter : meName) + ' 님이 정산을 올렸습니다',
                  '결재하러 가기',
                )
              })
            }
          >
            결재 올리기
          </button>
        ) : null}

        {/* 돌려보내도 결재 기록은 지우지 않는다 — 누가 언제
            돌려보냈는지가 남아야 한다. */}
        {(isAcc || isCeo || me?.role === 'admin') && ev.status === 'submitted' ? (
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await rejectSettle(ev, uid)
                tell(
                  'no',
                  [ev.createdBy ?? ''],
                  meName + ' 님이 돌려보냈습니다',
                  '다시 고치러 가기',
                )
              })
            }
          >
            돌려보내기
          </button>
        ) : null}

        {/* 지급이 끝나지 않은 동안은 차례가 남아 있다. 대표 결재가
            끝나도 돈은 아직 안 나갔다 — 그때는 회계 차례다. */}
        {ev.status !== 'paid' && turn.length ? (
          <button
            className="btn sm"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                tell(
                  'ask',
                  turn,
                  p.status === 'approved'
                    ? '결재는 끝났고 지급만 남았습니다 · 올린 사람 ' + drafter
                    : '결재가 기다리고 있습니다 · 올린 사람 ' + drafter,
                  p.status === 'approved' ? '지급 처리하러 가기' : '결재하러 가기',
                )
                setNudged(turn.map(name).join(', ') + ' 님에게 보냈습니다')
                setTimeout(() => setNudged(''), 3000)
              })
            }
          >
            알림 다시 보내기
          </button>
        ) : null}

        {isAcc && !didAcc && ev.status === 'submitted' ? (
          <button
            className="btn primary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await logApproval(ev.id, 'accounting', uid, '', ev.approvalRound)
                const pz = progress(ev, {
                  roles,
                  approvals: savedApprovals(),
                  confirmUids,
                })
                const left = pz.acc.filter((u) => !pz.okAcc.includes(u))
                if (!pz.accDone) {
                  tell(
                    'ask',
                    left,
                    `${meName} 님이 회계 승인했습니다 · ${left.length}명 남았습니다`,
                    '결재하러 가기',
                  )
                } else {
                  /* 회계가 끝나면 돈을 받을 사람들에게 먼저 간다.
                     자기 금액을 보고 확인해야 대표 단추가 열린다. */
                  if (pz.missConf.length) {
                    tell(
                      'ask',
                      pz.missConf,
                      '회계 승인이 끝났습니다 · 내 사례비를 확인해 주세요',
                      '내 금액 확인하기',
                    )
                  }
                  tell(
                    'ask',
                    pz.ceo,
                    '회계 승인이 끝났습니다 · ' +
                      (pz.confirmDone
                        ? '최종결재 차례입니다'
                        : `팀원 확인 과반까지 ${pz.confirmNeed - pz.okConf.length}명 남았습니다`),
                    '결재하러 가기',
                  )
                }
              })
            }
          >
            회계 승인
          </button>
        ) : null}

        {iConfirm && !didConf && p.accDone && ev.status === 'submitted' ? (
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await logApproval(ev.id, 'confirm', uid, '', ev.approvalRound)
                /* ── 과반을 채운 사람이 대표를 부른다 ──
                   회계가 끝날 때 대표에게 「과반까지 N명 남았습니다」가
                   가고, 그걸로 끝이었다. 그 N명이 다 누르고 차례가
                   넘어와도 대표는 모른 채였다 — 정산이 대표 손에
                   와 있는데 아무도 부르지 않았다.

                   과반을 채우는 그 한 번만 보낸다. 누를 때마다 보내면
                   남은 사람이 누를수록 대표 쪽이 시끄러워진다. */
                const pz = progress(ev, {
                  roles,
                  approvals: savedApprovals(),
                  confirmUids,
                })
                if (pz.confirmDone && !pz.ceoDone && !p.confirmDone) {
                  tell(
                    'ask',
                    pz.ceo,
                    `팀원 확인이 끝났습니다 · 최종결재 차례입니다 · 올린 사람 ${drafter}`,
                    '최종결재하러 가기',
                  )
                }
              })
            }
          >
            내 금액 확인했습니다
          </button>
        ) : null}

        {iConfirm && !didConf && !p.accDone && ev.status === 'submitted' ? (
          <span className="hint">
            회계 검토가 끝나면 확인 단추가 열립니다. 금액이 아직 바뀔 수
            있습니다.
          </span>
        ) : null}

        {/* ── 팀원 확인 다음이 대표 최종결재다 ──
            전에는 회계만 끝나면 이 단추가 열렸다. 화면에는 「회계와
            팀원 확인이 끝나면 열립니다」라고 써 놓고, 팀원이 한 명도
            확인하지 않아도 결재가 찍혔다. 순서가 글로만 있었던 것이다.

            그렇다고 아예 막지는 않는다. 팀원이 둘이면 과반이 곧
            전원이라, 한 사람이 답을 안 하면 정산 전체가 멈춘다.
            과반 전에도 누를 수는 있되 사유를 받고, 그 사유와 확인
            안 한 사람 이름이 결재 기록에 남는다. */}
        {isCeo && p.accDone && !p.ceoDone && ev.status === 'submitted' ? (
          <button
            className={p.confirmDone ? 'btn primary' : 'btn'}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                let note = ''
                if (!p.confirmDone) {
                  const why = window.prompt(
                    skipAsk(
                      p.missConf.map(name),
                      p.confirmNeed - p.okConf.length,
                    ),
                    '',
                  )
                  if (!why?.trim()) return
                  note =
                    `팀원 확인 ${p.missConf.length}명 미확인 ` +
                    `(${p.missConf.map(name).join(', ')}) — 사유: ${why.trim()}`
                } else if (p.missConf.length) {
                  /* 과반을 넘겨 열렸어도 확인 안 한 사람 이름은 남는다. */
                  note = `팀원 확인 ${p.missConf.length}명 미확인 — ${p.missConf.map(name).join(', ')}`
                }
                await logApproval(ev.id, 'ceo', uid, note, ev.approvalRound)
                /* 「지급만 남았습니다」를 기안자에게만 보내던 때가 있었다.
                   기안자가 대표일 때가 많아 자기가 자기한테 보내는 꼴이었고,
                   정작 돈을 보내는 회계는 한 통도 못 받았다. */
                tell(
                  'ask',
                  p.acc,
                  meName + ' 님이 최종결재했습니다 · 지급 차례입니다',
                  '지급 처리하러 가기',
                )
                const drafter = ev.createdBy
                if (drafter && drafter !== uid && !p.acc.includes(drafter)) {
                  tell(
                    'ok',
                    [drafter],
                    meName + ' 님이 최종결재했습니다 · 회계가 지급합니다',
                    '정산표 보기',
                  )
                }
              })
            }
          >
            {p.confirmDone ? '최종결재' : '팀원 확인 없이 최종결재'}
          </button>
        ) : null}
      </div>

      {/* ── 지급 처리 ── */}
      {canPay && p.status === 'approved' ? (
        <div style={{ marginTop: 14, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>지급 처리</div>
          <div className="field">
            <label htmlFor="payOn">이체일</label>
            <input
              id="payOn"
              type="date"
              value={payOn}
              onChange={(e) => setPayOn(e.target.value)}
            />
          </div>
          {sortedBanks.length ? (
            <div className="field">
              <label htmlFor="payBank">나간 통장</label>
              <select
                id="payBank"
                value={payBank}
                onChange={(e) => setPayBank(e.target.value)}
              >
                <option value="">— 장부에 안 넣음 —</option>
                {sortedBanks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="note n-info" style={{ fontSize: 12.5 }}>
              통장이 하나도 없어서 장부에 넣을 수가 없습니다. 통장을 먼저
              등록하시면 여기서 같이 들어갑니다.
            </div>
          )}
          <div className="note n-info" style={{ fontSize: 12.5, marginTop: 8 }}>
            실지급 {won(c.payTotal)} · 원천세 {won(whTotalOf(ev))}은 회사가
            부담하고 다음 달에 따로 신고합니다.
          </div>
          <button
            className="btn primary"
            style={{ marginTop: 10 }}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await markPaid(ev, {
                  on: payOn,
                  bank: payBank,
                  withheld: false,
                  uid,
                  ledger,
                })
                /* 돈이 나갔다는 건 받는 사람들이 알아야 한다. 이건
                   한 사람 일이 아니라 채널로 간다 — 돈 채널을 따로
                   둔 기관이면 그쪽으로 간다. */
                const out = paidSay(
                  ev,
                  payOn,
                  {
                    gross: c.payTotal,
                    tax: whTotalOf(ev),
                    net: c.payTotal,
                    withheld: false,
                    bankName: banks.find((b) => b.id === payBank)?.name ?? '',
                  },
                  slack,
                  here(),
                )
                void slackSay(slack, out.kind, out.say, { topic: 'settle' })
              })
            }
          >
            지급 완료로 기록
          </button>
        </div>
      ) : null}

      {/* ─── 장부 누락 ───
          통장을 안 고르고 지급하면 돈은 나갔는데 장부에는 줄이 없다.
          지금이라도 넣을 수 있게 둔다. */}
      {ev.status === 'paid' && !inLedger ? (
        sortedBanks.length ? (
          <div className="note n-warn" style={{ margin: '14px 0 0' }}>
            <b>이 정산은 회계장부에 안 들어갔습니다.</b>
            <br />
            지급할 때 나간 통장을 안 골라서 장부에 줄이 생기지 않았습니다. 돈은
            나갔으니 지금이라도 넣어주세요.
            {/* ── 두 번 들어가는 걸 막는다 (2026-12-14) ──
                시트를 먼저 가져왔으면 그 줄이 이미 장부에 있다. 그
                상태에서 여기를 누르면 같은 돈이 두 줄이 된다.
                가져오기 쪽은 막혀 있는데 이쪽은 안 막혀 있었다. */}
            {dup.length ? (
              <div
                className="note n-bad"
                style={{ margin: '10px 0 0', fontSize: 12.5 }}
              >
                <b>장부에 같은 돈이 이미 있습니다.</b> 넣으면 두 줄이 됩니다 —
                먼저 확인해 주세요.
                {dup[0].gap < 0 ? (
                  <>
                    {' '}
                    지급일이 비어 있어 금액만으로 찾았습니다.
                  </>
                ) : null}
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {dup.slice(0, 3).map((d) => (
                    <li key={d.id}>
                      {d.on} · {won(c.payTotal)} · {d.memo || '내역 없음'} (
                      {clashFrom(d.src)})
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {canPay ? (
              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  marginTop: 10,
                }}
              >
                {!ev.paidOn ? (
                  <input
                    type="date"
                    aria-label="이체일"
                    value={fixOn}
                    onChange={(e) => setFixOn(e.target.value)}
                    style={{ width: 150 }}
                  />
                ) : null}
                <select
                  value={fixBank}
                  onChange={(e) => setFixBank(e.target.value)}
                  style={{ width: 170 }}
                >
                  <option value="">나간 통장 고르기</option>
                  {sortedBanks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      fixLedger(ev, { bank: fixBank, ledger, on: fixOn }),
                    )
                  }
                >
                  장부에 넣기
                </button>
                <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                  {ev.paidOn ? `${ev.paidOn} ` : ''}출금 {won(c.payTotal)}
                  {!ev.paidOn ? ' · 지급일이 비어 있어 이체일을 받습니다' : ''}
                </span>
              </div>
            ) : (
              <div style={{ marginTop: 8, fontSize: 12.5 }}>
                회계 담당자가 넣을 수 있습니다.
              </div>
            )}
          </div>
        ) : (
          <div className="note n-info" style={{ margin: '14px 0 0', fontSize: 12.5 }}>
            회계장부에는 아직 안 들어갔습니다. 통장을 등록하면 이 화면에서 바로
            넣을 수 있습니다.
          </div>
        )
      ) : null}

      {err ? (
        <div className="note n-bad" style={{ marginTop: 10 }}>
          {err}
        </div>
      ) : null}
      {nudged ? (
        <div className="note n-info" style={{ marginTop: 10, fontSize: 12.5 }}>
          {nudged}
        </div>
      ) : null}

      {/* ── 의견 ──
          결재에 올라간 정산은 올린 사람과 회계만 고친다. 고칠 수
          없는 사람에게도 할 말은 있다 — 확인을 누르거나 안 누르거나
          둘뿐이면, 안 누른 까닭이 어디에도 안 남는다. */}
      {ev.status === 'submitted' || ev.status === 'paid' ? (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 6 }}>
            의견
          </div>
          <div className="inrow">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="할 말을 적어주세요"
              aria-label="의견"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && note.trim() && !busy) {
                  e.preventDefault()
                  void sayNote()
                }
              }}
            />
            <button
              className="btn"
              disabled={busy || !note.trim()}
              onClick={() => void sayNote()}
            >
              의견 남기기
            </button>
          </div>
          <div className="hint">
            기록에 남고 올린 사람과 회계에게 알림이 갑니다.
          </div>
        </div>
      ) : null}

      {/* ── 고친 내역 ──
          확인을 누른 뒤에도 숫자는 바뀔 수 있다. 막지 않는 대신
          무엇이 언제 누구 손에 바뀌었는지를 여기서 펼쳐 본다.
          접어 두는 까닭은 평소에는 볼 일이 없기 때문이다. */}
      {evLog.length ? (
        <div style={{ marginTop: 14 }}>
          <button
            className="btn sm"
            aria-expanded={showLog}
            onClick={() => setShowLog((v) => !v)}
          >
            {showLog ? '고친 내역 접기' : `고친 내역 ${evLog.length}번`}
          </button>
          {showLog ? (
            <ul className="log" style={{ marginTop: 8 }}>
              {[...evLog]
                .sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))
                .map((r, i) => (
                  <li key={`${r.at}_${i}`}>
                    <b>
                      {ymdhm(r.at)} · {name(r.by) || '누군가'}
                    </b>
                    {(r.fields ?? []).map((f, j) => (
                      <div key={j} style={{ paddingLeft: 10 }}>
                        {f.l} <s>{f.from}</s> → <b>{f.to}</b>
                      </div>
                    ))}
                  </li>
                ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {/* ── 기록 ── */}
      {mine.length ? (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 6 }}>
            기록
          </div>
          <ul className="log">
            {[...mine]
              .sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))
              .map((a) => (
                <li key={a.id}>
                  {ymdhm(a.at)} · {name(a.uid)} ·{' '}
                  {/* submit 은 ApprovalKind 에 없는데 기록에는 남아 있다
                      — 옛 앱이 상신을 그렇게 적었다. 이름이 없으면
                      기록에 영어가 그대로 나온다. */}
                  {(
                    {
                      accounting: '회계 승인',
                      confirm: '팀원 확인',
                      ceo: '최종결재',
                      paid: '지급',
                      reject: '돌려보냄',
                      submit: '결재 올림',
                      note: '의견',
                    } as Record<string, string>
                  )[a.kind] ?? a.kind}
                  {(a as { note?: string }).note
                    ? ` — ${(a as { note?: string }).note}`
                    : ''}
                </li>
              ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}

/** 결재 단계 한 줄. 모양은 기존 ERP 의 .step 을 그대로 쓴다. */
function Step({
  n,
  state,
  title,
  children,
}: {
  n: number
  state: 'done' | 'now' | ''
  title: string
  children?: React.ReactNode
}) {
  return (
    <div className={`step${state ? ' ' + state : ''}`}>
      <span className="dot">{state === 'done' ? '✓' : n}</span>
      <div style={{ minWidth: 0 }}>
        <div className="t">{title}</div>
        <div className="m">{children}</div>
      </div>
    </div>
  )
}
