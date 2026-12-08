/* ─── 팀원 확인 대상 ───
   정산표에 이름이 올라 있고 ERP 계정이 연결된 사람들.
   명부에만 있고 계정이 없는 사람은 누를 방법이 없으니 안 센다 —
   세면 과반이 영영 안 차서 결재가 멈춘다.

   정산 화면과 결재 패널이 같은 답을 써야 한다. 두 군데서 따로 세면
   한쪽은 「과반 넘음」이고 다른 쪽은 「대기」가 된다. */

import type { MbEvent, Member, Person } from '../../types/db'

export function confirmUidsOf(
  ev: MbEvent,
  people: Record<string, Person & { uid?: string }>,
  members: Record<string, Member>,
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const m of ev.members ?? []) {
    const pr = m.pid ? people[m.pid] : undefined
    const u = pr?.uid && members[pr.uid] ? pr.uid : ''
    if (u && !seen.has(u)) {
      seen.add(u)
      out.push(u)
    }
  }
  return out
}
