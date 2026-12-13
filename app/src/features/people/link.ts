/* ─── 명부와 ERP 계정 잇기 ───
   사람이 두 군데에 산다.

     명부(people)   정산표의 이름칸이 고르는 목록. 계좌·세무 구분이 여기 있다.
     계정(members)  회사 메일로 로그인한 사람. 결재 도장을 찍는 주체다.

   둘을 잇는 끈은 people 레코드의 uid 한 칸뿐이다. 그 칸이 비어 있으면
   정산표에 이름은 올라 있는데 「팀원 확인」을 누를 방법이 없다 —
   2026-12-13 회의에서 「연동이 안 돼 있나 봐」로 나온 것이 이것이다.
   끈이 끊긴 채로도 화면은 멀쩡해 보이기 때문에, 몇 명이 끊겨 있는지
   세어서 보여주지 않으면 아무도 모른다.

   여기는 셈만 한다. 저장은 화면에서 한다. */

import type { Member, Person } from '../../types/db'

export type PersonFull = Person & { uid?: string }

/** uid → 보여줄 이름. 이름이 없으면 메일 앞부분. */
export function memberName(members: Record<string, Member>, uid: string): string {
  const m = members[uid]
  if (!m) return ''
  return m.name || (m.email ? m.email.split('@')[0] : '')
}

/** 「고나연」과 「나연」은 같은 사람인가.
 *  명부에는 부르는 이름이, 계정에는 메일에 딸린 본명이 들어 있다.
 *  성을 뗀 쪽이 뒤에 그대로 붙어 있으면 같은 사람으로 본다.
 *  어디까지나 추천이다 — 실제로 잇는 것은 사람이 누른다. */
export function sameHuman(a: unknown, b: unknown): boolean {
  const x = String(a ?? '').replace(/\s/g, '')
  const y = String(b ?? '').replace(/\s/g, '')
  if (!x || !y) return false
  if (x === y) return true
  const lo = x.length < y.length ? x : y
  const hi = x.length < y.length ? y : x
  return lo.length >= 2 && hi.length - lo.length <= 2 && hi.slice(-lo.length) === lo
}

export interface LinkRow {
  p: PersonFull
  /** 이어져 있는 계정. 없으면 빈 문자열. */
  uid: string
  /** 안 이어졌을 때, 이름으로 보아 이 계정 같다는 추천. */
  guess: string
  /** uid 는 적혀 있는데 그런 계정이 없다. 계정을 지웠거나 잘못 적혔다. */
  dead: boolean
}

function byName(a: PersonFull, b: PersonFull): number {
  return String(a.name ?? '').localeCompare(String(b.name ?? ''), 'ko')
}

/** 명부 한 줄씩, 계정과 이어졌는지와 추천.
 *  한 계정이 두 사람에게 추천되면 둘 다 추천을 거둔다 —
 *  둘 중 누구인지는 사람만 안다. */
export function linkRows(
  people: Record<string, PersonFull>,
  members: Record<string, Member>,
): LinkRow[] {
  const list = Object.values(people).sort(byName)

  const taken = new Set<string>()
  for (const p of list) if (p.uid && members[p.uid]) taken.add(p.uid)

  const draft = list.map((p) => {
    const uid = p.uid && members[p.uid] ? p.uid : ''
    const dead = Boolean(p.uid) && !uid
    let guess = ''
    if (!uid) {
      const hit = Object.keys(members).filter(
        (u) => !taken.has(u) && sameHuman(memberName(members, u), p.name),
      )
      if (hit.length === 1) guess = hit[0]
    }
    return { p, uid, guess, dead }
  })

  /* 같은 계정을 두 사람이 가리키는 추천은 버린다. */
  const n = new Map<string, number>()
  for (const r of draft) if (r.guess) n.set(r.guess, (n.get(r.guess) ?? 0) + 1)
  for (const r of draft) if (r.guess && (n.get(r.guess) ?? 0) > 1) r.guess = ''

  return draft
}

export interface LinkCount {
  all: number
  linked: number
  unlinked: number
  guess: number
  dead: number
}

export function linkCount(rows: LinkRow[]): LinkCount {
  return {
    all: rows.length,
    linked: rows.filter((r) => r.uid).length,
    unlinked: rows.filter((r) => !r.uid).length,
    guess: rows.filter((r) => !r.uid && r.guess).length,
    dead: rows.filter((r) => r.dead).length,
  }
}

/** 로그인은 하는데 명부에 없는 사람. 이름이 비슷한 명부가 있으면
 *  새로 만들 게 아니라 그 줄에 이어야 하므로 여기서 뺀다. */
export function membersNotInPeople(
  people: Record<string, PersonFull>,
  members: Record<string, Member>,
): Member[] {
  const list = Object.values(people)
  const have = new Set(list.map((p) => p.uid).filter(Boolean) as string[])
  return Object.keys(members)
    .filter((u) => {
      const nm = memberName(members, u)
      if (!nm || have.has(u)) return false
      return !list.some((p) => sameHuman(p.name, nm))
    })
    .map((u) => members[u])
    .sort((a, b) =>
      memberName(members, a.uid).localeCompare(memberName(members, b.uid), 'ko'),
    )
}

export interface LooseName {
  n: string
  /** 정산표에 몇 줄 걸려 있는지 */
  c: number
}

interface EvLike {
  members?: { pid?: string; n?: string }[]
}

/** 정산표에 글자로만 있고 명부에는 없는 이름.
 *  이 줄들은 사람 단위로 합산되지 않아서, 같은 사람에게 두 번 준 돈이
 *  두 사람 몫으로 보인다. */
export function namesNotInPeople(
  events: Iterable<EvLike>,
  people: Record<string, PersonFull>,
): LooseName[] {
  const live = (pid?: string) => Boolean(pid && people[pid])
  const known = new Set(
    Object.values(people)
      .map((p) => String(p.name ?? '').trim())
      .filter(Boolean),
  )
  const m = new Map<string, number>()
  for (const ev of events) {
    for (const x of ev.members ?? []) {
      const nm = String(x?.n ?? '').trim()
      if (!nm || live(x?.pid) || known.has(nm)) continue
      m.set(nm, (m.get(nm) ?? 0) + 1)
    }
  }
  return [...m.entries()]
    .map(([n, c]) => ({ n, c }))
    .sort((a, b) => a.n.localeCompare(b.n, 'ko'))
}
