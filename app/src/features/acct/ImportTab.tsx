/* ─── 회계 시트 가져오기 ───
   붙여넣고, 뭐가 들어갈지 먼저 보고, 그 다음에 넣는다.
   넣기 전에 못 보여주면 768줄을 눈 감고 넣는 것이 된다. */

import { useMemo, useState } from 'react'
import { useCollection } from '../../hooks/useCollection'
import { put } from '../../services/docs'
import { clashFrom, parseSheet, type ImpKind, type ImpRow } from './import'
import { won } from '../format'
import type { LedRowFull } from './ledger'
import type { Bank } from '../../types/db'

type BankFull = Bank & { open?: number; openOn?: string }

const KIND_LABEL: Record<ImpKind, string> = {
  add: '새로',
  over: '덮어씀',
  skip: '건너뜀',
  err: '못 넣음',
}

const KIND_COLOR: Record<ImpKind, string> = {
  add: 'var(--info)',
  over: 'var(--muted)',
  skip: 'var(--muted)',
  err: 'var(--bad, #c0392b)',
}

const DIR_LABEL: Record<string, string> = {
  in: '입금',
  out: '출금',
  move: '이동',
}

export function ImportTab({ canEdit }: { canEdit: boolean }) {
  const { rows: ledger, byId } = useCollection<LedRowFull>('ledger')
  const { rows: banks } = useCollection<BankFull>('banks')

  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  /* 겹쳐 보이는 줄은 기본으로 안 넣는다. 넣고 나서 지우는 것보다
     안 넣고 나중에 넣는 쪽이 훨씬 쉽다. */
  const [withDup, setWithDup] = useState(false)
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')

  const existing = useMemo(() => new Set(byId.keys()), [byId])
  const res = useMemo(
    () => (text.trim() ? parseSheet(text, banks, existing, ledger) : null),
    [text, banks, existing, ledger],
  )

  /* 실제로 넣을 줄. 겹치는 줄은 사람이 켜야 들어간다. */
  const going = (r: ImpRow) => Boolean(r.row) && (withDup || !r.clash)
  const goN = res ? res.rows.filter(going).length : 0

  const bankName = (id?: string) => banks.find((b) => b.id === id)?.name ?? '—'

  if (!banks.length) {
    return (
      <section className="card">
        <h2>가져오기</h2>
        <div className="empty" style={{ padding: '28px 8px' }}>
          <strong>통장부터 만들어야 합니다</strong>
          시트의 「계좌」 칸과 통장 이름이 같아야 어느 통장 거래인지 압니다.
        </div>
      </section>
    )
  }

  async function go() {
    if (!res || busy) return
    const list = res.rows.filter(going)
    if (!list.length) return
    const held = res.dup && !withDup ? ` 겹쳐 보이는 ${res.dup}줄은 빼고 넣습니다.` : ''
    if (
      !window.confirm(
        `장부에 ${list.length}줄을 넣습니다 (덮어씀 ${res.over}줄 포함).${held} 계속할까요?`,
      )
    )
      return
    setBusy(true)
    setErr('')
    setMsg('')
    let i = 0
    try {
      for (const r of list) {
        if (!r.row) continue
        const { id, ...body } = r.row
        await put('ledger', id, { ...body, updatedAt: new Date().toISOString() })
        i++
      }
      setMsg(`${i}줄을 장부에 넣었습니다.`)
      setText('')
    } catch (e) {
      /* 몇 줄까지 들어갔는지 말해 줘야 한다. 「실패」라고만 하면
         다시 붙여넣어야 하는지 아닌지를 알 수가 없다.
         (같은 순번은 덮어쓰기라 다시 붙여넣어도 두 번 안 들어간다) */
      setErr(
        `${i}줄까지 넣고 멈췄습니다 — ${String(
          (e as { message?: string })?.message ?? e,
        )}. 고친 뒤 그대로 다시 붙여넣으면 됩니다.`,
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack">
      <section className="card">
        <h2>회계 시트 가져오기</h2>
        <p className="hint" style={{ margin: '0 0 12px' }}>
          회계 시트의 <b>세부내역</b> 탭에서 옮길 줄을 머리글째 골라 복사한 뒤 아래에
          붙여넣으세요. 넣기 전에 무엇이 들어갈지 먼저 보여드립니다.
        </p>

        <ul className="hint" style={{ margin: '0 0 12px', paddingLeft: 18 }}>
          <li>
            <b>이월금액</b>은 장부에 안 넣습니다. 통장의 시작 잔액에 넣어야 잔액이
            두 배가 되지 않습니다.
          </li>
          <li>
            <b>금액이 마이너스</b>인 줄은 방향을 뒤집습니다. 「출금 −3만」은 입금
            3만입니다.
          </li>
          <li>
            <b>통장이동</b>은 두 줄을 한 줄로 합칩니다. 보낸 줄과 받은 줄을 같이
            붙여넣어야 합니다.
          </li>
          <li>
            같은 <b>순번</b>은 같은 줄입니다. 두 번 붙여넣어도 두 번 들어가지
            않습니다.
          </li>
          <li>
            <b>ERP 가 이미 적어 둔 줄</b>과 겹쳐 보이면 빼고 넣습니다. 지급완료나
            지출결의서로 장부에 들어간 돈이 통장에도 찍히기 때문입니다.
          </li>
        </ul>

        <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 8 }}>
          지금 등록된 통장: {banks.map((b) => b.name).join(' · ')}
        </div>

        <textarea
          rows={8}
          value={text}
          disabled={busy}
          placeholder={'순번\t월별\t날짜\t사업명\t…  (시트에서 복사해서 붙여넣기)'}
          onChange={(e) => {
            setText(e.target.value)
            setMsg('')
            setErr('')
          }}
          style={{ width: '100%', fontFamily: 'ui-monospace, monospace', fontSize: 12 }}
        />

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
      </section>

      {res ? (
        <section className="card">
          <h2>이렇게 들어갑니다</h2>
          <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 10 }}>
            새로 <b style={{ color: 'var(--ink)' }}>{res.add}</b>줄 · 덮어씀{' '}
            <b style={{ color: 'var(--ink)' }}>{res.over}</b>줄 · 건너뜀 {res.skip}줄 ·
            못 넣음{' '}
            <b style={{ color: res.err ? KIND_COLOR.err : 'var(--ink)' }}>{res.err}</b>
            줄
            {res.dup ? (
              <>
                {' · '}
                겹쳐 보임{' '}
                <b style={{ color: 'var(--warn)' }}>{res.dup}</b>줄
              </>
            ) : null}
          </div>

          {/* ── 검산 ──
              지급완료로 ERP 가 이미 만든 줄 위에 통장 시트를 얹으면 같은
              돈이 두 줄이 된다. 순번이 없는 줄이라 덮어쓰기도 안 걸린다. */}
          {res.dup ? (
            <div className="note n-warn" style={{ marginBottom: 10 }}>
              <b>이미 장부에 있는 줄과 겹쳐 보이는 게 {res.dup}줄</b> 있습니다.
              통장·금액·방향이 같고 날짜가 사흘 안입니다 — 지급완료나
              지출결의서로 ERP 가 이미 적어 둔 줄일 수 있습니다.
              <div className="scroll" style={{ marginTop: 10 }}>
                <table>
                  <thead>
                    <tr>
                      <th>시트 순번</th>
                      <th>시트 날짜</th>
                      <th style={{ textAlign: 'right' }}>금액</th>
                      <th>장부에 있는 줄</th>
                    </tr>
                  </thead>
                  <tbody>
                    {res.rows
                      .filter((r) => r.clash)
                      .map((r) => (
                        <tr key={`c${r.line}-${r.seq}`}>
                          <td style={{ whiteSpace: 'nowrap' }}>{r.seq}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{r.row?.on}</td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {won(r.row?.amt ?? 0)}
                          </td>
                          <td>
                            {r.clash!.on} · {clashFrom(r.clash!.src)}
                            {r.clash!.memo ? ` · ${r.clash!.memo}` : ''}
                            {r.clash!.gap ? ` (${r.clash!.gap}일 차이)` : ''}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  marginTop: 10,
                  fontSize: 13,
                }}
              >
                <input
                  type="checkbox"
                  checked={withDup}
                  onChange={(e) => setWithDup(e.target.checked)}
                />
                겹쳐 보이는 {res.dup}줄도 넣기 — 서로 다른 거래가 맞을 때만
                켜주세요
              </label>
            </div>
          ) : null}

          {res.warn.map((w) => (
            <div key={w} className="note n-info" style={{ marginBottom: 8 }}>
              {w}
            </div>
          ))}

          {res.err ? (
            <div className="note n-bad" style={{ marginBottom: 10 }}>
              못 넣는 줄 {res.err}개는 빼고 넣습니다. 고친 뒤 그 줄만 다시
              붙여넣어도 됩니다.
            </div>
          ) : null}

          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>순번</th>
                  <th />
                  <th>날짜</th>
                  <th>구분</th>
                  <th>통장</th>
                  <th>적요</th>
                  <th style={{ textAlign: 'right' }}>금액</th>
                </tr>
              </thead>
              <tbody>
                {res.rows.map((r: ImpRow) => (
                  <tr key={`${r.line}-${r.seq}`}>
                    <td style={{ whiteSpace: 'nowrap', color: 'var(--muted)' }}>
                      {r.seq || '—'}
                    </td>
                    <td
                      style={{
                        whiteSpace: 'nowrap',
                        color: r.clash ? 'var(--warn)' : KIND_COLOR[r.kind],
                      }}
                    >
                      {r.clash ? (withDup ? '겹침·넣음' : '겹침·뺌') : KIND_LABEL[r.kind]}
                    </td>
                    {r.row ? (
                      <>
                        <td style={{ whiteSpace: 'nowrap' }}>{r.row.on}</td>
                        <td>{DIR_LABEL[r.row.dir]}</td>
                        <td>
                          {bankName(r.row.bank)}
                          {r.row.dir === 'move' ? ` → ${bankName(r.row.to)}` : ''}
                        </td>
                        <td>
                          {r.row.memo || r.row.item || '—'}
                          <span
                            style={{
                              color: 'var(--faint)',
                              fontSize: 12,
                              marginLeft: 6,
                            }}
                          >
                            {r.row.biz}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {r.row.dir === 'in' ? '+' : r.row.dir === 'out' ? '−' : ''}
                          {won(r.row.amt)}
                        </td>
                      </>
                    ) : (
                      <td colSpan={5} style={{ color: KIND_COLOR[r.kind] }}>
                        {r.why}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="row" style={{ marginTop: 12, gap: 8 }}>
            {canEdit ? (
              <button
                className="btn primary"
                disabled={busy || !goN}
                onClick={() => void go()}
              >
                {busy ? '넣는 중…' : `장부에 ${goN}줄 넣기`}
              </button>
            ) : (
              <span className="hint">장부를 고칠 수 있는 사람만 넣을 수 있습니다.</span>
            )}
            <button className="btn" disabled={busy} onClick={() => setText('')}>
              지우기
            </button>
            <span style={{ flex: 1 }} />
            <span style={{ fontSize: 13, color: 'var(--muted)' }}>
              지금 장부 {ledger.length}줄
            </span>
          </div>
        </section>
      ) : null}
    </div>
  )
}
