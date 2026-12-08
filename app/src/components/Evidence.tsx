/* ─── 증빙 / 첨부 파일 ───
   지출결의서에서는 「증빙」(영수증·이체확인증), 공문에서는
   「첨부 파일」(회의록·제안서)이다. 같은 자리를 쓰되 말이 다르다 —
   하는 일이 다르기 때문이다.

   사진은 줄여서 올린다. 요즘 폰 사진은 한 장에 5MB가 넘는데
   영수증은 1600px 이면 글자가 다 읽힌다. */

import { useRef, useState } from 'react'
import { Icon } from './Icon'
import { put } from '../services/docs'
import { fileBackend } from '../services/files'
import { readImage, scaleTo, cvBlob } from '../features/img'
import {
  attLines,
  canAttach,
  canDeleteFile,
  evFiles,
  kb,
  overLimit,
  uploadError,
  EV_SIZE,
  type EvFile,
} from '../features/docs/evidence'
import { docStatus, type Doc } from '../features/docs/doc'

interface Props {
  doc: Doc
  uid: string
  isAdmin: boolean
  isAccounting: boolean
  nameOf: (uid: string) => string
}

export function Evidence({ doc, uid, isAdmin, isAccounting, nameOf }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const [err, setErr] = useState('')
  const [ask, setAsk] = useState(-1)

  const files = evFiles(doc)
  const can = canAttach(doc, uid, { isAdmin, isAccounting })
  const st = docStatus(doc)
  const isDoc = doc.type !== 'expense'

  async function add(list: File[]) {
    setErr('')
    if (!list.length || !can) return
    const tooMany = overLimit(files.length, list.length)
    if (tooMany) {
      setErr(tooMany)
      return
    }
    setBusy(true)
    const B = fileBackend()
    const added: EvFile[] = []
    for (const f of list) {
      try {
        if (f.size > EV_SIZE * 1024 * 1024) throw new Error(EV_SIZE + 'MB가 넘습니다')
        if (/^image\//.test(f.type)) {
          const im = await readImage(f, EV_SIZE)
          const th = scaleTo(im, 200).toDataURL('image/jpeg', 0.68)
          const blob = await cvBlob(scaleTo(im, 1600), 0.82)
          const m = await B.put(doc.id, f.name, 'image/jpeg', blob, uid)
          m.th = th
          added.push(m)
        } else {
          added.push(
            await B.put(doc.id, f.name, f.type || 'application/octet-stream', f, uid),
          )
        }
      } catch (e) {
        const raw = e instanceof Error ? e.message : String(e)
        setErr((f.name || '파일') + ' — ' + uploadError(raw))
      }
    }
    if (added.length) {
      const next: Record<string, unknown> = {
        ...doc,
        files: [...files, ...added],
        updatedAt: new Date().toISOString(),
      }
      /* 공문은 올린 파일이 그대로 「붙임」 한 줄이 된다. */
      if (isDoc) {
        const att = (doc.att as { t?: string }[] | undefined) ?? []
        next.att = [...att, ...attLines(added)]
      }
      delete next.id
      try {
        await put('docs', doc.id, next)
      } catch {
        setErr('파일은 올렸는데 문서에 기록하지 못했습니다. 새로고침한 뒤 다시 올려주세요.')
      }
    }
    setBusy(false)
    if (input.current) input.current.value = ''
  }

  async function open(m: EvFile) {
    /* 주소를 받아온 뒤에 창을 열면 팝업 차단에 걸린다.
       먼저 빈 창을 띄워 둔다. */
    const w = window.open('', '_blank')
    try {
      const u = await fileBackend().url(m)
      if (!u) throw new Error('파일을 찾지 못했습니다')
      if (w) w.location.href = u
      else window.location.href = u
    } catch (e) {
      w?.close()
      setErr('파일을 열지 못했습니다 — ' + (e instanceof Error ? e.message : String(e)))
    }
  }

  async function drop(i: number) {
    const m = files[i]
    if (!m) return
    setAsk(-1)
    /* 보관함에서 못 지워도 목록에서는 뺀다 — 안 그러면 열리지도 않는
       줄이 영영 남는다. */
    void fileBackend().del(m).catch(() => {})
    const next: Record<string, unknown> = {
      ...doc,
      files: files.filter((_, k) => k !== i),
      updatedAt: new Date().toISOString(),
    }
    delete next.id
    try {
      await put('docs', doc.id, next)
    } catch {
      setErr('지우지 못했습니다')
    }
  }

  return (
    <section className="card">
      <h2>
        {isDoc ? '첨부 파일' : '증빙'} {files.length ? `(${files.length})` : ''}
      </h2>

      {isDoc ? (
        <p className="hint" style={{ margin: '0 0 10px' }}>
          {files.length
            ? '올린 파일은 아래 「붙임」 목록에 한 줄씩 들어갑니다. 문구는 고치실 수 있습니다.'
            : '회의록·제안서·포스터처럼 공문과 같이 보낼 파일을 올려두세요. 파일은 공문 PDF에 합쳐지지 않고 따로 보관됩니다.'}
        </p>
      ) : !files.length && st !== 'draft' ? (
        <div className="note n-warn" style={{ margin: '0 0 12px' }}>
          증빙이 없습니다. 영수증·견적서·이체확인증을 붙여두면 결산과 감사
          때 이 문서 하나로 끝납니다.
        </div>
      ) : !files.length ? (
        <p className="hint" style={{ margin: '0 0 10px' }}>
          영수증·견적서를 미리 붙여두면 결재자가 바로 확인할 수 있습니다.
        </p>
      ) : null}

      {files.length ? (
        <div className="evgrid">
          {files.map((m, i) => {
            const del = canDeleteFile(doc, m, uid, { isAdmin, isAccounting })
            const face = m.th || (m.u && /^image\//.test(m.t ?? '') ? m.u : '')
            return (
              <div className={'ev' + (ask === i ? ' sure' : '')} key={i}>
                {face ? (
                  <button
                    type="button"
                    className="shot"
                    style={{ backgroundImage: `url(${face})` }}
                    aria-label={`${m.n} 열기`}
                    onClick={() => void open(m)}
                  />
                ) : (
                  <button
                    type="button"
                    className="shot file"
                    aria-label={`${m.n} 열기`}
                    onClick={() => void open(m)}
                  >
                    <Icon name="clip" />
                    {/pdf/i.test(m.t ?? '') ? 'PDF' : '파일'}
                  </button>
                )}
                <span className="cap">
                  <b title={m.n}>{m.n}</b>
                  {kb(m.s)} · {nameOf(String(m.by ?? '')) || '알 수 없음'}
                </span>
                {del && ask !== i ? (
                  <button
                    type="button"
                    className="x"
                    aria-label="삭제"
                    onClick={() => setAsk(i)}
                  >
                    ×
                  </button>
                ) : null}
                {del && ask === i ? (
                  <div className="ask">
                    <div>
                      <b>지울까요?</b>
                      <button
                        type="button"
                        className="btn danger sm"
                        onClick={() => void drop(i)}
                      >
                        지움
                      </button>{' '}
                      <button type="button" className="btn sm" onClick={() => setAsk(-1)}>
                        취소
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : null}

      {can ? (
        <>
          <div
            className={'drop' + (over ? ' over' : '')}
            style={files.length ? { marginTop: 10 } : undefined}
            role="button"
            tabIndex={0}
            onClick={() => input.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') input.current?.click()
            }}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              void add([...e.dataTransfer.files])
            }}
          >
            {busy ? '올리는 중…' : '눌러서 파일 고르기 · 또는 여기로 끌어다 놓기'}
            <br />
            <span style={{ fontSize: 11, color: 'var(--faint)' }}>
              사진·PDF · 한 개 {EV_SIZE}MB까지 · 사진은 자동으로 줄여서 올립니다
            </span>
          </div>
          <input
            ref={input}
            type="file"
            accept="image/*,application/pdf"
            multiple
            hidden
            onChange={(e) => void add([...(e.target.files ?? [])])}
          />
        </>
      ) : !files.length ? (
        <div className="empty" style={{ padding: '20px 8px' }}>
          첨부된 파일이 없습니다.
        </div>
      ) : null}

      {err ? (
        <div className="note n-bad" style={{ marginTop: 10, fontSize: 12.5 }}>
          {err}
        </div>
      ) : null}
    </section>
  )
}
