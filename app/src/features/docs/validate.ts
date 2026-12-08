/* 올리기 전에 빈 칸을 한 번 본다.
   꼭 채워야 하는 칸은 서식이 정한다 (apply.ts 의 r). 지출결의서와
   공문은 서식이 없으니 여기 적어 둔다 — 받는 사람 없이 나간
   지출결의서는 승인까지 가고도 송금할 데가 없다. */

import { applySchema } from './apply'
import type { Doc } from './doc'
import { expTotal } from './preview'

/** 꼭 채워야 하는 칸이 비었는가. 올리기 전에 한 번 본다. */
export function missingFields(d: Doc): string[] {
  const A = applySchema(d.type)
  if (A) {
    return A.f.filter((f) => f.r && !String(d[f.k] ?? '').trim()).map((f) => f.l)
  }
  if (d.type === 'expense') {
    const out: string[] = []
    if (!expTotal(d)) out.push('내역')
    if (!String(d.payee ?? '').trim()) out.push('받는 사람')
    return out
  }
  const out: string[] = []
  if (!String(d.to ?? '').trim()) out.push('수신')
  if (!String(d.subject ?? '').trim()) out.push('제목')
  return out
}
