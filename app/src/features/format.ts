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
