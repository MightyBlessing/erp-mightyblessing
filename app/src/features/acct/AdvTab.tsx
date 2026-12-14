import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useCollection } from '../../hooks/useCollection'
import { useAuth } from '../../services/auth'
import { useMembers, nameOfWith } from '../../hooks/useOrg'
import { put, remove, newId } from '../../services/docs'
import { sortAdv, advOpen, advSum, advByPerson, ADV_WAYS, type Adv } from './adv'
import { type LedRowFull } from './ledger'
import { useLists } from '../conf/lists'
import { won, today } from '../format'
import type { Bank, MbEvent } from '../../types/db'

export function AdvTab({ canEdit }: { canEdit: boolean }) {
  const lists = useLists()
  const { session } = useAuth()
  const uid = session?.user.id ?? ''
  const members = useMembers()
  const { rows: list } = useCollection<Adv>('adv')
  const { rows: banks } = useCollection<Bank>('banks')
  const { rows: events } = useCollection<MbEvent>('events')
  const { byId: ledger } = useCollection<LedRowFull>('ledger')
  void ledger

  const [sp, setSp] = useSearchParams()
  const showDone = sp.get('who') === 'all'

  const [draft, setDraft] = useState<Partial<Adv> | null>(null)
  const [err, setErr] = useState('')
  const [del, setDel] = useState('')

  const name = (u: string) => nameOfWith(members, u)
  const open = advOpen(list)
  const view = showDone ? sortAdv(list) : open
  const byPerson = advByPerson(list, name)

  /* 올린 사람 본인, 아니면 회계 */
  const own = (a: Adv) => a.uid === uid || canEdit

  function toggleDone(v: boolean) {
    const next = new URLSearchParams(sp)
    if (v) next.set('who', 'all')
    else next.delete('who')
    setSp(next, { replace: true })
  }

  async function save() {
    const d = draft
    if (!d) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.on ?? ''))) {
      setErr('낸 날짜를 넣어주세요')
      return
    }
    if (!(Number(d.amt) > 0)) {
      setErr('금액을 넣어주세요')
      return
    }
    if (!(d.item ?? '').trim()) {
      setErr('무엇에 썼는지 적어주세요')
      return
    }
    setErr('')
    const { id, ...body } = d as Adv
    await put('adv', id || newId('ad'), {
      ...body,
      item: (d.item ?? '').trim(),
      uid: body.uid || uid,
      state: body.state || 'open',
      updatedAt: new Date().toISOString(),
    })
    setDraft(null)
  }

  async function markDone(a: Adv, bank: string) {
    await put('adv', a.id, {
      ...a,
      id: undefined,
      state: 'done',
      doneOn: today(),
      doneBank: bank,
      updatedAt: new Date().toISOString(),
    })
  }

  return (
    <div className="stack">
      {draft ? (
        <section className="card">
          <h2>{draft.id ? '고치기' : '대신 낸 돈 적기'}</h2>
          <div className="row3">
            <div className="field">
              <label htmlFor="adOn">낸 날</label>
              <input
                id="adOn"
                type="date"
                value={draft.on ?? today()}
                onChange={(e) => setDraft({ ...draft, on: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="adAmt">금액</label>
              <input
                id="adAmt"
                type="number"
                inputMode="numeric"
                value={draft.amt ?? ''}
                onChange={(e) => setDraft({ ...draft, amt: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label htmlFor="adWay">어떻게</label>
              <select
                id="adWay"
                value={draft.way ?? '개인카드'}
                onChange={(e) => setDraft({ ...draft, way: e.target.value })}
              >
                {ADV_WAYS.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="adItem">무엇에 썼는지</label>
            <input
              id="adItem"
              value={draft.item ?? ''}
              onChange={(e) => setDraft({ ...draft, item: e.target.value })}
              placeholder="예: 스태프 야식 · 주차비 · 케이블 구입"
            />
          </div>
          <div className="row2">
            <div className="field">
              <label htmlFor="adBiz">사업</label>
              <select
                id="adBiz"
                value={draft.biz ?? lists.biz[0]}
                onChange={(e) => setDraft({ ...draft, biz: e.target.value })}
              >
                {lists.biz.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="adEv">행사</label>
              <select
                id="adEv"
                value={draft.ev ?? ''}
                onChange={(e) => setDraft({ ...draft, ev: e.target.value })}
              >
                <option value="">— 고르지 않음 —</option>
                {events.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name || '(이름 없음)'}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {err ? <div className="note n-bad">{err}</div> : null}
          <div className="actions" style={{ marginTop: 10 }}>
            <button className="btn primary" onClick={() => void save()}>
              저장
            </button>
            <button className="btn" onClick={() => setDraft(null)}>
              취소
            </button>
          </div>
        </section>
      ) : null}

      {byPerson.length ? (
        <section className="card">
          <h2>아직 못 받은 돈</h2>
          <div className="people">
            {byPerson.map((p) => (
              <div className="person" key={p.key}>
                <span className="nm">{p.name}</span>
                <span style={{ color: 'var(--muted)', fontSize: 12.5 }}>{p.n}건</span>
                <b>{won(p.amt)}</b>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 10, fontSize: 13, color: 'var(--muted)' }}>
            모두 합쳐 <b style={{ color: 'var(--ink)' }}>{won(advSum(open))}</b>
          </div>
        </section>
      ) : null}

      <section className="card">
        <div className="filterbar">
          <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="checkbox"
              checked={showDone}
              onChange={(e) => toggleDone(e.target.checked)}
            />
            받아 간 것도 보기
          </label>
          <span style={{ flex: 1 }} />
          <button
            className="btn primary"
            onClick={() => setDraft({ on: today(), way: '개인카드', biz: lists.biz[0] })}
          >
            대신 낸 돈 적기
          </button>
        </div>
      </section>

      <section className="card">
        {!view.length ? (
          <div className="empty">
            <strong>{showDone ? '아무것도 없습니다' : '못 받은 돈이 없습니다'}</strong>
            개인 돈으로 먼저 낸 게 있으면 여기 적어두시면 됩니다.
          </div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>낸 날</th>
                  <th>누가</th>
                  <th>무엇에</th>
                  <th className="num">금액</th>
                  <th>상태</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {view.map((a) => (
                  <tr key={a.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{a.on}</td>
                    <td>{(a.uid ? name(a.uid) : '') || a.name || '—'}</td>
                    <td>
                      {a.item}
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {a.way}
                        {a.biz ? ` · ${a.biz}` : ''}
                      </div>
                    </td>
                    <td className="num">{won(a.amt)}</td>
                    <td>
                      {a.state === 'done' ? (
                        <span style={{ color: 'var(--muted)' }}>
                          {a.doneOn} 받아 감
                        </span>
                      ) : (
                        <span style={{ color: 'var(--warn)' }}>못 받음</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {a.state !== 'done' && canEdit ? (
                        <button
                          className="btn sm"
                          onClick={() => void markDone(a, banks[0]?.id ?? '')}
                        >
                          갚았음
                        </button>
                      ) : null}{' '}
                      {own(a) ? (
                        <>
                          {del === a.id ? (
                            <>
                              <button
                                className="btn danger sm"
                                onClick={() => {
                                  setDel('')
                                  void remove('adv', a.id)
                                }}
                              >
                                지움
                              </button>{' '}
                              <button className="btn sm" onClick={() => setDel('')}>
                                그만
                              </button>
                            </>
                          ) : (
                            <>
                              <button className="btn sm" onClick={() => setDraft(a)}>
                                고치기
                              </button>{' '}
                              <button className="btn sm" onClick={() => setDel(a.id)}>
                                지우기
                              </button>
                            </>
                          )}
                        </>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
