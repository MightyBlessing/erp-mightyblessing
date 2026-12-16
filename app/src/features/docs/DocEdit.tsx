/* ─── 문서 작성 화면 ───
   수빈님 시안 3쪽. 지금까지 새 앱의 작성 화면에는 본문·금액·날짜
   세 칸밖에 없었다. 공문의 수신·제목·아래 표도, 지출결의서의 항목도,
   신청서의 칸들도 못 적었다 — 미리보기는 그걸 전부 그리고 있는데
   채울 데가 없었다는 뜻이다.

   서식마다 화면을 따로 그리지 않는다. 신청서는 apply.ts 의 칸 목록을
   그대로 읽어서 그린다. 서식을 하나 더 만들어도 여기는 안 고친다. */

import { useMemo } from 'react'
import type { Doc } from './doc'
import type { ApplyField } from './apply'
import { applySchema } from './apply'
import { OFFICIAL_FORMS, OFFICIAL_FORM_LABEL } from './new'
import { expTotal, METHODS, type ExpenseItem } from './preview'
import { useLists } from '../conf/lists'
import { won, num } from '../format'
import type { MbEvent } from '../../types/db'

type Patch = (p: Partial<Doc>) => void

interface Props {
  doc: Doc
  onChange: Patch
  events: MbEvent[]
}

export function DocEdit({ doc, onChange, events }: Props) {
  if (doc.type === 'expense') return <ExpenseEdit doc={doc} onChange={onChange} events={events} />
  if (applySchema(doc.type)) return <ApplyEdit doc={doc} onChange={onChange} />
  return <OfficialEdit doc={doc} onChange={onChange} />
}

/* ── 공문 ── */

function OfficialEdit({ doc, onChange }: { doc: Doc; onChange: Patch }) {
  const paras = (doc.paras as string[] | undefined) ?? []
  const ov = (doc.ov as { k?: string; v?: string }[] | undefined) ?? []
  const att = (doc.att as { t?: string }[] | undefined) ?? []
  const form = String(doc.form ?? 'rent')

  /* 서식을 바꾸면 인사말과 아래 표가 통째로 바뀐다. 이미 쓴 글을
     말없이 지우면 안 되니, 손댄 흔적이 있으면 묻는다. */
  function pickForm(k: string) {
    const f = OFFICIAL_FORMS[k]
    if (!f) return
    const written =
      paras.some((p) => p.trim()) || ov.some((r) => (r.v ?? '').trim())
    if (
      written &&
      !window.confirm('서식을 바꾸면 지금 적은 본문과 아래 표가 서식 기본값으로 바뀝니다. 바꿀까요?')
    ) {
      return
    }
    onChange({
      form: k,
      title: f.t || doc.title,
      subject: f.t || '',
      paras: f.p.slice(),
      ov: f.k.map((kk) => ({ k: kk, v: '' })),
    })
  }

  return (
    <>
      <div className="row2">
        <div className="field">
          <label htmlFor="ofForm">서식</label>
          <select id="ofForm" value={form} onChange={(e) => pickForm(e.target.value)}>
            {Object.keys(OFFICIAL_FORMS).map((k) => (
              <option key={k} value={k}>
                {OFFICIAL_FORM_LABEL[k] ?? k}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ofScope">보내는 곳</label>
          <select
            id="ofScope"
            value={String(doc.scope ?? 'out')}
            onChange={(e) => onChange({ scope: e.target.value })}
          >
            <option value="out">기관 밖으로</option>
            <option value="in">안에서 쓰는 문서</option>
          </select>
        </div>
      </div>

      <div className="row2">
        <div className="field">
          <label htmlFor="ofTo">수신</label>
          <input
            id="ofTo"
            value={String(doc.to ?? '')}
            onChange={(e) => onChange({ to: e.target.value })}
            placeholder="예: ○○교회 담임목사"
          />
        </div>
        <div className="field">
          <label htmlFor="ofCc">참조</label>
          <input
            id="ofCc"
            value={String(doc.cc ?? '')}
            onChange={(e) => onChange({ cc: e.target.value })}
            placeholder="없으면 비워두세요"
          />
        </div>
      </div>

      <div className="field">
        <label htmlFor="ofSubject">제목</label>
        <input
          id="ofSubject"
          value={String(doc.subject ?? '')}
          onChange={(e) => onChange({ subject: e.target.value, title: e.target.value })}
        />
      </div>

      <h3 className="edh">본문</h3>
      <p className="hint" style={{ margin: '0 0 8px' }}>
        한 문단이 종이에서 「1.」 「2.」 한 줄이 됩니다.
      </p>
      {paras.map((p, i) => (
        <div className="field" key={i}>
          <label htmlFor={`ofP${i}`}>{i + 1}.</label>
          <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <textarea
              id={`ofP${i}`}
              rows={2}
              value={p}
              onChange={(e) => {
                const next = [...paras]
                next[i] = e.target.value
                onChange({ paras: next })
              }}
            />
            <button
              className="btn sm"
              aria-label={`${i + 1}번 문단 빼기`}
              onClick={() => onChange({ paras: paras.filter((_, j) => j !== i) })}
            >
              ×
            </button>
          </div>
        </div>
      ))}
      <div className="actions" style={{ marginTop: 4 }}>
        <button className="btn sm" onClick={() => onChange({ paras: [...paras, ''] })}>
          + 문단 넣기
        </button>
      </div>

      <h3 className="edh">아래 표</h3>
      <p className="hint" style={{ margin: '0 0 8px' }}>
        「가. 행사명 …」으로 종이에 찍힙니다. 비워 둔 줄은 안 나갑니다.
      </p>
      <div className="scroll">
        <table>
          <tbody>
            {ov.map((r, i) => (
              <tr key={i}>
                <td style={{ width: 150 }}>
                  <input
                    value={r.k ?? ''}
                    aria-label={`${i + 1}번째 항목 이름`}
                    onChange={(e) => {
                      const next = [...ov]
                      next[i] = { ...next[i], k: e.target.value }
                      onChange({ ov: next })
                    }}
                  />
                </td>
                <td>
                  <input
                    value={r.v ?? ''}
                    aria-label={`${r.k || i + 1} 내용`}
                    onChange={(e) => {
                      const next = [...ov]
                      next[i] = { ...next[i], v: e.target.value }
                      onChange({ ov: next })
                    }}
                  />
                </td>
                <td style={{ width: 34 }}>
                  <button
                    className="del"
                    aria-label="줄 빼기"
                    onClick={() => onChange({ ov: ov.filter((_, j) => j !== i) })}
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions" style={{ marginTop: 6 }}>
        <button className="btn sm" onClick={() => onChange({ ov: [...ov, { k: '', v: '' }] })}>
          + 줄 넣기
        </button>
      </div>

      <h3 className="edh">붙임</h3>
      {!att.length ? <p className="hint" style={{ margin: '0 0 8px' }}>붙임이 없으면 「끝.」만 찍힙니다.</p> : null}
      {att.map((a, i) => (
        <div className="field" key={i}>
          <label htmlFor={`ofA${i}`}>붙임 {i + 1}</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              id={`ofA${i}`}
              value={a.t ?? ''}
              onChange={(e) => {
                const next = [...att]
                next[i] = { t: e.target.value }
                onChange({ att: next })
              }}
              placeholder="예: 행사 계획서 1부"
            />
            <button
              className="btn sm"
              aria-label={`붙임 ${i + 1} 빼기`}
              onClick={() => onChange({ att: att.filter((_, j) => j !== i) })}
            >
              ×
            </button>
          </div>
        </div>
      ))}
      <div className="actions" style={{ marginTop: 4 }}>
        <button className="btn sm" onClick={() => onChange({ att: [...att, { t: '' }] })}>
          + 붙임 넣기
        </button>
      </div>

      <h3 className="edh">시행 정보</h3>
      <div className="row2">
        <div className="field">
          <label htmlFor="ofSigner">서명</label>
          <input
            id="ofSigner"
            value={String(doc.signer ?? '')}
            onChange={(e) => onChange({ signer: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="ofDate">기안일</label>
          <input
            id="ofDate"
            type="date"
            value={String(doc.date ?? '')}
            onChange={(e) => onChange({ date: e.target.value })}
          />
        </div>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 4, fontSize: 13 }}>
        <input
          className="chk"
          type="checkbox"
          checked={doc.seal !== false}
          onChange={(e) => onChange({ seal: e.target.checked })}
        />
        직인 자리를 넣는다
      </label>
      <p className="hint" style={{ marginTop: 6 }}>
        주소·전화·메일은 시스템 설정에서 따라옵니다. 이 문서에서만 다르게
        나가야 하면 아래에서 고치세요.
      </p>
      <div className="row2">
        <div className="field">
          <label htmlFor="ofAddr">주소</label>
          <input
            id="ofAddr"
            value={String(doc.addr ?? '')}
            onChange={(e) => onChange({ addr: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="ofEmail">메일</label>
          <input
            id="ofEmail"
            value={String(doc.email ?? '')}
            onChange={(e) => onChange({ email: e.target.value })}
          />
        </div>
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor="ofTel1">전화</label>
          <input
            id="ofTel1"
            value={String(doc.tel1 ?? '')}
            onChange={(e) => onChange({ tel1: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="ofTel2">전화 2</label>
          <input
            id="ofTel2"
            value={String(doc.tel2 ?? '')}
            onChange={(e) => onChange({ tel2: e.target.value })}
          />
        </div>
      </div>
    </>
  )
}

/* ── 지출결의서 ── */

function ExpenseEdit({ doc, onChange, events }: Props) {
  const lists = useLists()
  const items = ((doc.items as ExpenseItem[] | undefined) ?? []).slice()
  const evs = useMemo(
    () => [...events].sort((a, b) => String(b.on ?? '').localeCompare(String(a.on ?? ''))),
    [events],
  )

  function setItem(i: number, p: Partial<ExpenseItem>) {
    const next = items.map((it, j) => (i === j ? { ...it, ...p } : it))
    onChange({ items: next })
  }

  return (
    <>
      <div className="row2">
        <div className="field">
          <label htmlFor="exTitle">제목</label>
          <input
            id="exTitle"
            value={String(doc.title ?? '')}
            onChange={(e) => onChange({ title: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="exDate">기안일</label>
          <input
            id="exDate"
            type="date"
            value={String(doc.date ?? '')}
            onChange={(e) => onChange({ date: e.target.value })}
          />
        </div>
      </div>

      <div className="row2">
        <div className="field">
          <label htmlFor="exEv">행사</label>
          <select
            id="exEv"
            value={String(doc.eventId ?? '')}
            onChange={(e) => onChange({ eventId: e.target.value })}
          >
            <option value="">(지정 안 함)</option>
            {evs.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name || '(이름 없음)'}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="exAcct">계정과목</label>
          <select
            id="exAcct"
            value={String(doc.account ?? '')}
            onChange={(e) => onChange({ account: e.target.value })}
          >
            {lists.accounts.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="row2">
        <div className="field">
          <label htmlFor="exMethod">어떻게 결제했나</label>
          <select
            id="exMethod"
            value={String(doc.method ?? 'bank')}
            onChange={(e) => onChange({ method: e.target.value })}
          >
            {Object.entries(METHODS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          {/* 이미 낸 돈인지 앞으로 나갈 돈인지가 여기서 갈린다.
              적어 두지 않으면 장부에 「계좌이체」로 들어가서, 돌려줄
              돈이 아무 데서도 안 잡힌다. */}
          <div className="hint" style={{ marginTop: 5 }}>
            {String(doc.method ?? 'bank') === 'adv'
              ? '본인 돈으로 먼저 쓴 건입니다. 승인 뒤 회계 → 대신결제에서 돌려드립니다.'
              : String(doc.method ?? 'bank') === 'card'
                ? '마블 법인카드로 이미 결제한 건입니다. 통장에서는 카드 대금으로 빠집니다.'
                : '장부의 결제방법 칸에 그대로 들어갑니다.'}
          </div>
        </div>
        <div className="field">
          <label htmlFor="exDue">지급 희망일</label>
          <input
            id="exDue"
            type="date"
            value={String(doc.dueDate ?? '')}
            onChange={(e) => onChange({ dueDate: e.target.value })}
          />
        </div>
      </div>

      <div className="field">
        <label htmlFor="exPayee">받는 사람 / 거래처</label>
        <input
          id="exPayee"
          value={String(doc.payee ?? '')}
          onChange={(e) => onChange({ payee: e.target.value })}
        />
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor="exBank">은행</label>
          <input
            id="exBank"
            value={String(doc.payeeBank ?? '')}
            onChange={(e) => onChange({ payeeBank: e.target.value })}
            placeholder="예: 국민"
          />
        </div>
        <div className="field">
          <label htmlFor="exAcctNo">계좌번호</label>
          <input
            id="exAcctNo"
            value={String(doc.payeeAcct ?? '')}
            onChange={(e) => onChange({ payeeAcct: e.target.value })}
          />
        </div>
      </div>

      <h3 className="edh">내역</h3>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>항목</th>
              <th style={{ width: 72 }}>수량</th>
              <th style={{ width: 116 }}>단가</th>
              <th className="num" style={{ width: 106 }}>
                금액
              </th>
              <th>비고</th>
              <th style={{ width: 34 }} />
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i}>
                <td>
                  <input
                    value={it.name ?? ''}
                    aria-label={`${i + 1}번째 항목`}
                    placeholder="항목"
                    onChange={(e) => setItem(i, { name: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    aria-label={`${i + 1}번째 수량`}
                    value={String(it.qty ?? '')}
                    onChange={(e) => setItem(i, { qty: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    aria-label={`${i + 1}번째 단가`}
                    value={String(it.price ?? '')}
                    onChange={(e) => setItem(i, { price: e.target.value })}
                  />
                </td>
                <td className="num" style={{ fontFamily: 'var(--font-num)' }}>
                  {won(num(it.qty, 0) * num(it.price, 0))}
                </td>
                <td>
                  <input
                    value={it.note ?? ''}
                    aria-label={`${i + 1}번째 비고`}
                    placeholder="비고"
                    onChange={(e) => setItem(i, { note: e.target.value })}
                  />
                </td>
                <td>
                  <button
                    className="del"
                    aria-label="항목 삭제"
                    onClick={() => onChange({ items: items.filter((_, j) => j !== i) })}
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
            <tr>
              <th colSpan={3} style={{ textAlign: 'right' }}>
                합계
              </th>
              <th className="num" style={{ fontFamily: 'var(--font-num)' }}>
                {won(expTotal({ ...doc, items } as Doc))}
              </th>
              <th colSpan={2} />
            </tr>
          </tbody>
        </table>
      </div>
      <div className="actions" style={{ marginTop: 6 }}>
        <button
          className="btn sm"
          onClick={() => onChange({ items: [...items, { name: '', qty: 1, price: 0, note: '' }] })}
        >
          + 항목 넣기
        </button>
      </div>

      <div className="field" style={{ marginTop: 12 }}>
        <label htmlFor="exNote">비고</label>
        <textarea
          id="exNote"
          rows={3}
          value={String(doc.note ?? '')}
          onChange={(e) => onChange({ note: e.target.value })}
        />
      </div>
    </>
  )
}

/* ── 신청서 ── */

function ApplyEdit({ doc, onChange }: { doc: Doc; onChange: Patch }) {
  const lists = useLists()
  const A = applySchema(doc.type)
  if (!A) return null

  /* 계정과목처럼 설정에서 오는 보기는 여기서 채운다 —
     서식 표에 박아두면 설정을 고쳐도 안 따라온다. */
  const opts = (f: ApplyField): string[] =>
    f.k === 'acct' ? lists.accounts : (f.o ?? [])

  return (
    <>
      <div className="row2">
        <div className="field">
          <label htmlFor="apTitle">제목</label>
          <input
            id="apTitle"
            value={String(doc.title ?? '')}
            onChange={(e) => onChange({ title: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="apDate">기안일</label>
          <input
            id="apDate"
            type="date"
            value={String(doc.date ?? '')}
            onChange={(e) => onChange({ date: e.target.value })}
          />
        </div>
      </div>

      {A.f.map((f) => {
        const id = 'ap_' + f.k
        const v = doc[f.k]
        const label = (
          <label htmlFor={id}>
            {f.l}
            {f.r ? <span style={{ color: 'var(--bad)' }}> *</span> : null}
          </label>
        )
        if (f.t === 'a') {
          return (
            <div className="field" key={f.k}>
              {label}
              <textarea
                id={id}
                rows={3}
                placeholder={f.ph}
                value={String(v ?? '')}
                onChange={(e) => onChange({ [f.k]: e.target.value })}
              />
            </div>
          )
        }
        if (f.t === 's') {
          return (
            <div className="field" key={f.k}>
              {label}
              <select
                id={id}
                value={String(v ?? '')}
                onChange={(e) => onChange({ [f.k]: e.target.value })}
              >
                <option value="">(고르세요)</option>
                {opts(f).map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </div>
          )
        }
        return (
          <div className="field" key={f.k}>
            {label}
            <input
              id={id}
              type={f.t === 'd' ? 'date' : f.t === 'n' ? 'number' : 'text'}
              min={f.t === 'n' ? 0 : undefined}
              placeholder={f.ph}
              value={String(v ?? '')}
              onChange={(e) => onChange({ [f.k]: e.target.value })}
            />
            {f.t === 'n' && num(v, 0) > 0 ? (
              <p className="hint" style={{ margin: '4px 0 0' }}>
                {won(num(v, 0))}
              </p>
            ) : null}
          </div>
        )
      })}
    </>
  )
}
