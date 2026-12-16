/* ─── PDF 와 인쇄 ───
   erp.html 에서 그대로 옮겨왔다. 바뀐 건 하나뿐이다: 예전에는
   html2canvas 와 jsPDF 를 누를 때 CDN 에서 받아 왔는데, 이제는 같이
   묶어서 들고 다닌다. 다만 처음 화면이 뜰 때까지 기다리게 할 이유는
   없으니 import() 로 미뤄 둔다 — 누를 때 비로소 내려받는다.
   (CDN 이 막히거나 느린 날 PDF 가 안 나오던 것도 이걸로 없어진다.) */

import { previewHTML, docFileName, type PreviewCtx } from './preview'
import { paginate } from './paginate'
import type { Doc } from './doc'

/* PDF 와 인쇄는 #printroot 라는 칸 하나를 같이 쓴다. PDF 는 장을
   한 장씩 차례로 찍느라 몇 초가 걸리는데, 그 사이에 누가 인쇄를
   누르거나 PDF 를 다시 누르면 그 칸이 통째로 비워진다. 찍던 장이
   문서에서 사라지니 html2canvas 가 자기가 복사해 둔 사본에서
   그 장을 못 찾고 죽는다 — "Unable to find element in cloned iframe".
   가끔씩만 PDF 가 안 만들어지던 게 이것이다. 찍는 동안에는 그
   칸을 아무도 못 건드리게 한다. */
let CAPTURING = false

export function isCapturing(): boolean {
  return CAPTURING
}

/** 알림을 띄우는 자리. 화면마다 다르게 보여줄 수 있게 밖에서 받는다. */
export type Notify = (kind: 'ok' | 'bad', msg: string) => void

/* 로고와 직인은 data: 주소라도 붙자마자 바로 그려지지는 않는다.
   다 올라오기 전에 찍으면 빈 칸으로 나가거나 아예 크기를 못 잡는다. */
function waitImages(el: HTMLElement): Promise<unknown> {
  const imgs = Array.from(el.querySelectorAll('img'))
  return Promise.all(
    imgs.map((im) => {
      if (im.complete && im.naturalWidth) return null
      return new Promise<void>((res) => {
        const go = () => res()
        im.addEventListener('load', go, { once: true })
        im.addEventListener('error', go, { once: true })
        setTimeout(go, 2500)
      })
    }),
  )
}

/* 인쇄창을 거치면 브라우저가 날짜·쪽번호·웹주소를 종이에 같이 찍는다.
   그건 CSS로 못 막고 사람마다 설정이 달라진다. 그래서 화면을 직접 찍어
   A4 PDF 파일로 만든다. 설정을 건드릴 일이 없고 파일 이름도 정해진다. */
export async function savePdf(
  d: Doc,
  ctx: PreviewCtx,
  notify: Notify,
  onBusy?: (busy: boolean) => void,
): Promise<void> {
  const root = document.getElementById('printroot')
  if (!root) return
  if (CAPTURING) {
    notify('ok', 'PDF를 만드는 중입니다. 잠시만 기다려 주세요.')
    return
  }
  CAPTURING = true
  onBusy?.(true)
  const done = () => {
    CAPTURING = false
    root.className = ''
    root.innerHTML = ''
    onBusy?.(false)
  }

  root.innerHTML = previewHTML(d, ctx)
  root.className = 'cap'
  /* 장은 화면에서 쓰는 것과 같은 규칙으로 나눈다. 예전에는 문서
     전체를 한 장짜리 그림으로 찍어 놓고 픽셀로 잘랐다. 블록이
     어디 있는지 모르니 표가 반으로 갈리고 글자가 가로로 잘렸다. */
  try {
    paginate(root)
  } catch {
    /* 못 나누면 한 장으로 간다 */
  }

  try {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas'),
      import('jspdf'),
    ])
    await waitImages(root)

    let pgs = Array.from(root.querySelectorAll('.doc.page')) as HTMLElement[]
    if (!pgs.length) {
      const one = root.querySelector('.doc') as HTMLElement | null
      if (one) pgs = [one]
    }
    if (!pgs.length) throw new Error('문서를 찾지 못했습니다')

    const shots: HTMLCanvasElement[] = []
    for (const pg of pgs) {
      if (!document.body.contains(pg)) throw new Error('만드는 도중 문서가 닫혔습니다')
      shots.push(
        await html2canvas(pg, {
          scale: 2,
          backgroundColor: '#ffffff',
          useCORS: true,
          logging: false,
          width: pg.offsetWidth,
          height: pg.offsetHeight,
          windowWidth: pg.offsetWidth,
          scrollX: 0,
          scrollY: 0,
        }),
      )
    }
    if (!shots.length) throw new Error('화면을 그려내지 못했습니다')

    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'p' })
    /* 한 장이 곧 A4 한 장이다. 여백은 이미 장 안에 들어 있으니
       종이 전면에 그대로 얹는다. */
    shots.forEach((cv, i) => {
      if (!cv || !cv.width || !cv.height) return
      if (i) pdf.addPage()
      const mm = Math.min(297, (cv.height * 210) / cv.width)
      pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, mm)
    })
    pdf.save(docFileName(d) + '.pdf')
    notify('ok', 'PDF를 내려받았습니다')
    done()
  } catch (e) {
    /* ── 배포하면 열어 둔 탭이 사라진 파일을 부른다 ──
       PDF 라이브러리는 무거워서 누를 때 비로소 내려받는다. 그런데
       vite 는 배포할 때마다 그 파일 이름의 해시를 바꾸고, 옛 파일은
       지워진다. 그래서 배포 전에 열어 둔 탭에서 처음 PDF를 누르면
       「Failed to fetch dynamically imported module」로 떨어진다.
       코드가 틀린 게 아니라 그 이름의 파일이 더는 없는 것이다.

       여기서 자동으로 새로고침하지는 않는다. 이 단추는 편집 화면에도
       있어서, 저장 안 한 내용이 있으면 그대로 날아간다. 무슨 일인지
       말해 주고 사람이 누르게 한다. */
    const msg = e instanceof Error ? e.message : String(e)
    if (staleChunk(msg)) {
      notify(
        'bad',
        '새 버전이 배포되어 이 화면이 낡았습니다. 새로고침한 뒤 다시 눌러주세요 ' +
          '(저장 안 한 내용이 있으면 먼저 저장하세요).',
      )
      done()
      return
    }
    notify(
      'bad',
      'PDF를 만들지 못했습니다 (' + msg +
        '). 대신 인쇄를 눌러 PDF로 저장해 주세요.',
    )
    done()
  }
}

/* 브라우저 인쇄창을 열어 PDF로 저장하게 한다. 화면의 다른 요소는 숨기고
   공문 한 장만 A4에 올린다. 제목을 바꿔 두면 저장될 파일 이름이 된다. */
/** 배포로 파일 이름이 바뀌어 못 받아 온 것인가. 브라우저마다 문구가
 *  달라서 몇 가지를 같이 본다. */
export function staleChunk(msg: string): boolean {
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to fetch/i.test(
    msg,
  )
}

export function printDoc(d: Doc, ctx: PreviewCtx, notify: Notify): void {
  const root = document.getElementById('printroot')
  if (!root) return
  if (CAPTURING) {
    notify('ok', 'PDF를 만드는 중입니다. 끝나면 다시 눌러 주세요.')
    return
  }
  root.innerHTML = previewHTML(d, ctx)
  /* 화면 밖에 A4 폭으로 펼쳐 놓고 장을 나눈다. 안 보이는 채로는
     높이를 못 재서 한 장도 못 나눈다. */
  root.className = 'cap'
  try {
    paginate(root)
  } catch {
    /* 못 나누면 한 장으로 간다 */
  }
  root.className = ''

  const oldTitle = document.title
  document.title = docFileName(d)
  document.body.classList.add('printing')
  const done = () => {
    document.body.classList.remove('printing')
    root.innerHTML = ''
    document.title = oldTitle
    window.removeEventListener('afterprint', done)
  }
  window.addEventListener('afterprint', done)
  setTimeout(() => {
    try {
      window.print()
    } catch {
      notify('bad', '인쇄창을 열지 못했습니다')
      done()
    }
    setTimeout(done, 1500)
  }, 80)
}
