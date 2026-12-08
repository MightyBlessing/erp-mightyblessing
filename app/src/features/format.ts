/** 1,234,567원. 돈은 늘 이 모양으로만 보여준다. */
export function won(n: number | null | undefined): string {
  return Math.round(n ?? 0).toLocaleString('ko-KR') + '원'
}

/** 오늘 'YYYY-MM-DD'. 시간대는 브라우저를 따른다. */
export function today(): string {
  const d = new Date()
  const p = (v: number) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** 이번 달 'YYYY-MM' */
export function thisMonth(): string {
  return today().slice(0, 7)
}

/* ─── 아래 셋은 옛 erp.html 에서 그대로 옮겨왔다 ───
   공문은 문자열로 조립한 HTML 을 그대로 찍어서 종이로 만든다.
   리액트가 대신 막아주지 않으니, 넣는 값은 여기서 직접 막는다. */

/** HTML 에 집어넣기 전에 막는다. 공문 본문에 <, &, " 가 들어오면
 *  태그로 읽혀 문서가 깨지거나 남의 코드가 끼어든다. */
export function esc(s: unknown): string {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 숫자로. 못 읽으면 기본값. */
export function num(v: unknown, d = 0): number {
  const n = parseFloat(String(v))
  return Number.isNaN(n) ? d : n
}

/** 담아둔 값에서 날짜만. 시각이 붙어 있으면 이 컴퓨터 시간으로 바꿔서 끊는다.
 *  toISOString() 을 그냥 자르면 한국에서 새벽 0~9시에 「오늘」이 어제가 된다. */
export function ymd(v: unknown): string {
  const x = String(v ?? '')
  if (!x) return ''
  if (!x.includes('T')) return x.slice(0, 10)
  const d = new Date(x)
  if (Number.isNaN(d.getTime())) return x.slice(0, 10)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
