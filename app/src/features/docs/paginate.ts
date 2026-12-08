/* ─── 장 나누기 ───
   erp.html 에서 그대로 옮겨왔다. 미리보기·인쇄·PDF 가 모두 이 하나를
   쓴다. 셋이 서로 다른 방법으로 나누면 화면에서 본 것과 종이에 찍힌
   것이 달라지고, 그러면 미리보기가 거짓말이 된다.

   쪼갤 수 있는 건 본문 항목(li)과 표의 줄(tr)뿐이다. 나머지는
   통째로 넘어간다 — 발신명의와 직인이 따로 놀면 공문이 아니다. */

const MMPX = 96 / 25.4
/** A4 한 장. scrollHeight 는 안쪽 여백까지 센다. */
const PAGE_H = 297 * MMPX

interface Parts {
  kids: Element[]
  shell: (from: number) => HTMLElement
  into?: (sh: HTMLElement) => HTMLElement
}

/** 이 덩어리를 쪼갤 수 있나. 쪼갤 수 있으면 [껍데기 만드는 함수, 조각들] */
function splitParts(n: Node): Parts | null {
  if (!n || n.nodeType !== 1) return null
  const el = n as HTMLElement
  if (el.tagName === 'OL' && el.classList.contains('body')) {
    return {
      kids: Array.from(el.children),
      shell(from: number) {
        const o = el.cloneNode(false) as HTMLElement
        o.setAttribute('start', String(from + 1))
        /* 번호를 직접 그리므로 start 만으로는 안 된다. 세는 값도 옮긴다. */
        o.style.counterReset = 'bd ' + from
        return o
      },
    }
  }
  if (el.tagName === 'TABLE') {
    const rows = Array.from(el.querySelectorAll('tr'))
    if (rows.length < 2) return null
    return {
      kids: rows,
      shell() {
        const t = el.cloneNode(false) as HTMLTableElement
        t.appendChild(document.createElement('tbody'))
        return t
      },
      into(sh: HTMLElement) {
        return (sh as HTMLTableElement).tBodies[0] ?? sh
      },
    }
  }
  return null
}

export function paginate(host: HTMLElement): void {
  const doc = host.querySelector(':scope > .doc') as HTMLElement | null
  if (!doc) return
  if (doc.classList.contains('page')) return
  const kids = Array.from(doc.childNodes)
  const wrap = document.createElement('div')
  wrap.className = 'pages'
  doc.parentNode?.insertBefore(wrap, doc)
  doc.parentNode?.removeChild(doc)

  let page: HTMLElement = doc
  const made: HTMLElement[] = []
  function newPage() {
    page = doc!.cloneNode(false) as HTMLElement
    page.classList.add('page')
    /* 재는 동안에는 높이를 열어 둔다. 297mm 로 고정해 놓고 재면
       빈 장도 꽉 찬 것으로 나와서 한 줄도 못 담는다. */
    page.setAttribute('style', 'height:auto')
    wrap.appendChild(page)
    made.push(page)
  }
  const fits = () => page.scrollHeight <= Math.ceil(PAGE_H) + 1
  newPage()

  kids.forEach((n) => {
    page.appendChild(n)
    if (fits()) return
    page.removeChild(n)

    const sp = splitParts(n)
    if (sp) {
      const into = sp.into ?? ((x: HTMLElement) => x)
      let shell = sp.shell(0)
      page.appendChild(shell)
      for (let i = 0; i < sp.kids.length; i++) {
        into(shell).appendChild(sp.kids[i])
        if (fits()) continue
        into(shell).removeChild(sp.kids[i])
        /* 이 장에 한 줄도 못 넣었으면 그냥 밀어 넣는다. 안 그러면
           빈 장이 끝없이 늘어난다. */
        if (!into(shell).children.length) {
          shell.parentNode?.removeChild(shell)
          if (page.childNodes.length) newPage()
          shell = sp.shell(i)
          page.appendChild(shell)
          into(shell).appendChild(sp.kids[i])
          continue
        }
        newPage()
        shell = sp.shell(i)
        page.appendChild(shell)
        into(shell).appendChild(sp.kids[i])
      }
      return
    }

    if (page.childNodes.length) newPage()
    page.appendChild(n)
  })

  /* 끝에 빈 장이 남을 수 있다. */
  const last = wrap.lastChild as HTMLElement | null
  if (last && !last.childNodes.length) {
    wrap.removeChild(last)
    made.pop()
  }
  /* 다 담았으니 높이를 A4 로 되돌린다. */
  made.forEach((pg) => pg.removeAttribute('style'))
}
