/* ─── 화면 위의 종이 ───
   미리보기는 A4 한 장이어야 한다. 담는 칸이 그보다 좁다고 종이
   폭을 줄이면 줄바꿈이 달라지고, 그 순간 미리보기는 거짓말이 된다.
   폭은 그대로 두고 종이를 통째로 줄인다. (erp.html 의 fitPaper)

   리액트로 그리지 않고 HTML 을 통째로 꽂는다 — 이 글자들이 그대로
   종이에 찍히는 것이라, 인쇄·PDF 와 한 글자도 어긋나면 안 된다.
   넣는 값은 preview.ts 에서 esc() 로 전부 막는다. */

import { useEffect, useRef } from 'react'
import { paginate } from '../features/docs/paginate'
import { previewHTML, type PreviewCtx } from '../features/docs/preview'
import type { Doc } from '../features/docs/doc'

const A4W = (210 / 25.4) * 96

export function DocPaper({ doc, ctx }: { doc: Doc; ctx: PreviewCtx }) {
  const hostRef = useRef<HTMLDivElement>(null)

  /* 문서가 바뀌면 다시 그리고 다시 나눈다. ctx 는 매번 새 객체가
     오므로 의존성에 넣지 않는다 — 넣으면 끝없이 다시 그린다.
     로고·직인이 늦게 올라오면 doc 이 그대로라도 한 번은 다시 그려야
     해서, 그 둘만 따로 본다. */
  const html = previewHTML(doc, ctx)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    host.innerHTML = html
    try {
      paginate(host)
    } catch {
      /* 못 나누면 한 장으로 둔다. 안 보이는 것보다 낫다. */
    }

    function fit() {
      const h = hostRef.current
      if (!h) return
      const cs = getComputedStyle(h)
      const w =
        h.clientWidth -
        (parseFloat(cs.paddingLeft) || 0) -
        (parseFloat(cs.paddingRight) || 0)
      const z = w > 0 && w < A4W ? String(Math.max(0.35, w / A4W)) : '1'
      h.querySelectorAll<HTMLElement>('.doc').forEach((d) => {
        d.style.zoom = z
      })
    }
    fit()

    let t: ReturnType<typeof setTimeout> | null = null
    const onResize = () => {
      if (t) clearTimeout(t)
      t = setTimeout(fit, 120)
    }
    window.addEventListener('resize', onResize)
    return () => {
      if (t) clearTimeout(t)
      window.removeEventListener('resize', onResize)
    }
  }, [html])

  return <div className="docwrap" data-paper ref={hostRef} />
}
