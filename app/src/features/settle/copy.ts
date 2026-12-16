/* ─── 정산표를 밖으로 옮겨 적기 ───
   「표 복사」 — 양수빈, 2026-12-04 시안 4쪽.

   공문과 메일에 이 표를 손으로 옮겨 적다가 숫자가 어긋나는 일이
   있었다. 탭으로 나눠 두면 한글·엑셀에 붙일 때 칸이 그대로 선다. */

import { memberDays } from './compute'
import type { EventMember } from '../../types/db'

export const TABLE_HEAD = [
  '팀원',
  '사전 준비 및 실제 기여',
  '공연 당일 역할',
  '참가일수',
  /* 비고 칸은 걷어냈다. 화면에서 없앴는데 복사한 표에만 남아 있으면
     공문에 늘 빈 칸이 하나 선다. */
  '당일 일급',
  '준비 사례비',
  '지급액',
]

export interface TableNums {
  /** 사람마다 실제로 나갈 당일 일급. 등급(정상·부분·예외)마다 단가가
   *  달라서 「일수 × 단가」 하나로는 못 센다 — compute() 가 사람마다
   *  계산해 둔 값을 그대로 받는다. */
  dayPay: number[]
  /** 사람마다 실제로 나갈 준비 사례비. 줄여서 주는 경우 이미 줄어든 값이다. */
  alloc: number[]
  workedCount: number
  dayTotal: number
  prepTotal: number
  payTotal: number
}

/** 화면에 보이는 숫자 그대로 탭으로 나눈다.
 *  줄여서 지급되는 경우에는 적은 금액이 아니라 실제로 나갈 금액이다 —
 *  표에 보이는 것과 붙여 넣은 것이 다르면 그게 제일 나쁘다. */
export function tableTsv(ms: EventMember[], c: TableNums): string {
  const body = ms.map((m, i) => {
    const day = c.dayPay[i] ?? 0
    const prep = c.alloc[i] ?? 0
    return [
      m.n ?? '',
      m.p ?? '',
      m.r ?? '',
      String(memberDays(m)),
      String(day),
      String(prep),
      String(day + prep),
    ]
  })
  const foot = [
    '합계',
    '',
    '',
    String(c.workedCount),
    String(c.dayTotal),
    String(c.prepTotal),
    String(c.payTotal),
  ]
  return [TABLE_HEAD, ...body, foot].map((r) => r.join('\t')).join('\n')
}

/** 클립보드에 넣는다. 못 넣으면 못 넣었다고 한다 — 복사한 척하면
 *  사람이 붙여넣기를 눌러 보고서야 안 된 걸 안다.
 *
 *  writeText 는 https 가 아니거나 권한이 막히면 거절한다. 그때를 위해
 *  오래된 방법(execCommand)을 한 번 더 써 본다. 낡았지만 권한을 안
 *  묻고 아직 어디서나 된다. */
export async function toClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    /* 아래로 간다 */
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    /* 화면 밖에 두되 display:none 은 안 된다 — 안 보이는 칸은 고를 수 없다. */
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    ta.setAttribute('readonly', '')
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}
