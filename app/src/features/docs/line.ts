/* ─── 결재선 짜기 ───
   위에서부터 차례로 결재한다. 한 사람이 두 번 들어가면 자기 차례가
   두 번 와서 누가 아직 안 봤는지 셀 수 없게 된다 — 막는다.

   협조는 결재와 다르다. 「이 돈을 써도 되는가」를 정하는 게 결재라면,
   협조는 「통장에 돈이 있는가, 계정과목이 맞는가」를 보는 자리다.
   순서는 같은 줄에 세운다 — 따로 돌리면 둘 다 기다리다 아무도 안 본다.
   (erp.html 에서 옮김) */

import type { Doc, Step } from './doc'
import type { Role } from '../settle/progress'

export function newStep(uid: string, role?: string): Step {
  return { uid, state: 'pending', at: '', ...(role ? { role } : {}) }
}

export function stepRoleLabel(x: Step, i: number): string {
  if (x && x.role === 'coop') return '협조'
  return i === 0 ? '기안' : '결재'
}

export function accountingUids(roles: Record<string, Role>): string[] {
  return Object.keys(roles).filter((u) => roles[u] === 'accounting')
}

/** 회계 역할인 사람 중 아직 결재선에 없는 사람. 없으면 단추를 안 보인다 —
 *  누를 수 없는 단추를 보여 주는 건 거짓말이다. */
export function coopPick(d: Doc, roles: Record<string, Role>): string[] {
  const on = new Set((d.steps ?? []).map((x) => x.uid))
  return accountingUids(roles).filter((u) => !on.has(u))
}

/** 회계 협조를 기안자 바로 뒤에 끼운다. 결재가 다 끝난 뒤에 회계가
 *  보면 이미 늦다 — 그때는 되돌리는 일이 된다. */
export function addCoop(steps: Step[], uid: string): Step[] {
  const out = [...steps]
  out.splice(out.length ? 1 : 0, 0, newStep(uid, 'coop'))
  return out
}

/** ── 기안 자리는 고르는 게 아니라 올린 사람이다 (2026-12-20) ──
 *  결재선 맨 위 칸이 종이에 「기안」으로 찍히는데, 그 자리를 비워 두고
 *  아무나 골라 넣게 돼 있었다. 그래서 남의 이름으로 기안한 문서를 만들 수
 *  있었다. 그 사람이 승인을 눌러야 넘어가긴 하지만, 눌러 준 순간 종이에는
 *  그 사람이 올린 것으로 남는다 — 누가 쓴 돈인지가 뒤집히는 것이다.
 *
 *  ERP 에서 새로 만든 문서는 firstStep 이 이미 올린 사람을 세워 뒀는데,
 *  슬랙에서 온 초안은 결재선이 비어 있어 그 자리까지 골라야 했다.
 *
 *  올린 사람을 늘 맨 위에 세운다. 이미 결재선 어딘가에 있으면 찍힌 도장은
 *  그대로 두고 자리만 올린다. 협조로 들어와 있었더라도 맨 위는 기안이므로
 *  그 표를 뗀다 — 안 떼면 1번 칸이 「협조」로 찍힌다. */
export function drafterFirst(steps: Step[], drafter: string): Step[] {
  if (!drafter) return steps
  const mine = steps.find((s) => s.uid === drafter)
  const rest = steps.filter((s) => s.uid !== drafter)
  const { role: _r, ...head } = mine ?? newStep(drafter)
  void _r
  return [head as Step, ...rest]
}

/** 결재선 끝에 한 사람 더. 이미 있으면 그대로 둔다. */
export function addStep(steps: Step[], uid: string): Step[] {
  if (steps.some((s) => s.uid === uid)) return steps
  return [...steps, newStep(uid)]
}

export function removeStep(steps: Step[], i: number): Step[] {
  const out = [...steps]
  out.splice(i, 1)
  return out
}

/** 위아래로 한 칸. 이미 도장을 찍은 자리는 안 움직인다 —
 *  움직이면 「승인한 순서」와 「결재선 순서」가 어긋난다. */
export function moveStep(steps: Step[], i: number, dir: -1 | 1): Step[] {
  const j = i + dir
  if (j < 0 || j >= steps.length) return steps
  if (steps[i].state !== 'pending' || steps[j].state !== 'pending') return steps
  const out = [...steps]
  const t = out[i]
  out[i] = out[j]
  out[j] = t
  return out
}

/** 아직 결재선에 없는 구성원만. 같은 사람을 두 번 넣을 수 없다. */
export function pickable(
  steps: Step[],
  members: Record<string, { name?: string; email?: string }>,
  q: string,
): string[] {
  const on = new Set(steps.map((s) => s.uid))
  const needle = q.trim().toLowerCase()
  return Object.keys(members)
    .filter((u) => !on.has(u))
    .filter((u) => {
      if (!needle) return true
      const m = members[u]
      return `${m.name ?? ''} ${m.email ?? ''}`.toLowerCase().includes(needle)
    })
    .sort((a, b) =>
      String(members[a].name ?? '').localeCompare(String(members[b].name ?? ''), 'ko'),
    )
}
