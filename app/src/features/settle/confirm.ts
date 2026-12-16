/* ─── 팀원 확인 대상 ───
   정산표에 이름이 올라 있고 ERP 계정이 연결된 사람들.
   명부에만 있고 계정이 없는 사람은 누를 방법이 없으니 안 센다 —
   세면 과반이 영영 안 차서 결재가 멈춘다.

   정산 화면과 결재 패널이 같은 답을 써야 한다. 두 군데서 따로 세면
   한쪽은 「과반 넘음」이고 다른 쪽은 「대기」가 된다. */

import type { MbEvent, Member, Person } from '../../types/db'
import type { Role } from './progress'

export interface ConfirmList {
  /** 확인을 눌러야 하는 사람들 */
  uids: string[]
  /** 이름은 올라 있는데 계정이 없어서 누를 방법이 없는 사람 수 */
  noAcct: number
  /** 그 사람들의 이름. 「여섯 명」만 적으면 어느 줄을 고쳐야 하는지
   *  알 수가 없어서, 정산표를 한 줄씩 짚어 가며 찾게 된다. */
  noAcctNames: string[]
  /** 회계·대표라서 뺀 사람 수 */
  skipped: number
}

export function confirmListOf(
  ev: MbEvent,
  people: Record<string, Person & { uid?: string }>,
  members: Record<string, Member>,
  roles: Record<string, Role> = {},
): ConfirmList {
  const seen = new Set<string>()
  const uids: string[] = []
  const skippedUids = new Set<string>()
  const noAcctNames: string[] = []

  for (const m of ev.members ?? []) {
    /* ── 빈 줄은 사람이 아니다 ──
       「+ 팀원 추가」를 눌러 두고 이름을 안 적은 줄이 표 끝에 남는다.
       그걸 세는 바람에 「계정 없는 분 5명」 같은 말이 떴다 — 명부에
       없는 사람이 다섯이나 있는 줄 알고 찾아다니게 된다.
       이름도 명부 연결도 없으면 아무것도 아닌 줄이다. */
    const nm = String(m.n ?? '').trim()
    if (!nm && !m.pid) continue

    const pr = m.pid ? people[m.pid] : undefined
    const u = pr?.uid && members[pr.uid] ? pr.uid : ''
    if (!u) {
      if (!noAcctNames.includes(nm || '이름 없음')) {
        noAcctNames.push(nm || '이름 없음')
      }
      continue
    }
    /* ── 결재 단계에 이미 들어간 사람은 빼고 센다 ──
       회계는 2 단계에서 전원이 검토하고, 대표는 결재를 올리고 4 단계에서
       최종결재를 한다. 그 사람들을 팀원 확인에도 넣으면 같은 사람이
       두 번 세어진다 — 회계 두 명이 검토를 누른 것만으로 과반이
       차 버려서, 정작 돈을 받는 팀원은 한 명도 안 보고 넘어간다.
       팀원 확인은 「받는 사람이 제 금액을 봤는가」를 묻는 자리다. */
    const r = roles[u]
    if (r === 'accounting' || r === 'ceo') {
      skippedUids.add(u)
      continue
    }
    if (!seen.has(u)) {
      seen.add(u)
      uids.push(u)
    }
  }
  return {
    uids,
    noAcct: noAcctNames.length,
    noAcctNames,
    skipped: skippedUids.size,
  }
}

/** uid 목록만 필요한 자리를 위한 지름길. */
export function confirmUidsOf(
  ev: MbEvent,
  people: Record<string, Person & { uid?: string }>,
  members: Record<string, Member>,
  roles: Record<string, Role> = {},
): string[] {
  return confirmListOf(ev, people, members, roles).uids
}
