/* ─── 결재가 도는 동안 무엇이 바뀌었나 ───

   팀원이 「내 금액 확인했습니다」를 누른 뒤에도 숫자는 바뀔 수 있다.
   올린 사람과 회계가 고칠 수 있는 자리이기 때문이다. 그러면 확인한
   숫자와 지급되는 숫자가 달라진다.

   막지는 않는다 — 결재중에 틀린 걸 고치는 건 회계가 할 일이다.
   대신 무엇이 언제 누구 손에 바뀌었는지를 남긴다. 확인한 사람이
   나중에 「내가 본 게 이거였나」를 되짚을 수 있어야 한다.

   줄 모양은 옛 erp.html 의 ev.log 를 그대로 이어받았다. 같은 DB 를
   쓰고 옛 행사에 이미 쌓인 줄이 있다 — 모양을 바꾸면 그게 안 읽힌다. */

import { won } from '../format.ts'
import type { EventMember, MbEvent } from '../../types/db'

export interface DiffRow {
  k: string
  l: string
  from: string
  to: string
}

export interface EvLogRow {
  at: string
  by: string
  fields: DiffRow[]
}

/** 행사에 달린 칸들의 이름. 여기 없는 칸은 이력에 안 남는다 —
 *  메모나 슬랙 채널까지 남기면 정작 돈이 묻힌다. */
const EVF: Record<string, string> = {
  name: '행사명',
  on: '일자',
  place: '장소',
  mode: '잔여액 산출',
  net: '잔여액',
  rev: '수입',
  opex: '운영비',
  tax: '세금',
  rate: '정상 참석 일급',
  rate2: '부분 참석 일급',
  rate3: '예외적 지원 일급',
  ratio: '배정 비율',
  cap: '준비 사례비 상한',
  unit: '배분 단위',
  code: '행사 코드',
}

/** 돈이 움직이는 칸. 알림에 「돈에 관한 칸입니다」를 붙일지 가른다. */
const EVMONEY: Record<string, true> = {
  mode: true,
  unit: true,
  net: true,
  rev: true,
  opex: true,
  tax: true,
  rate: true,
  rate2: true,
  rate3: true,
  ratio: true,
  cap: true,
  members: true,
}

const WONF: Record<string, true> = {
  net: true,
  rev: true,
  opex: true,
  tax: true,
  rate: true,
  rate2: true,
  rate3: true,
  cap: true,
  unit: true,
}

function evShow(k: string, v: unknown): string {
  if (v == null || v === '') return '비어 있음'
  if (k === 'ratio') return String(v) + '%'
  if (k === 'mode') return v === 'calc' ? '수입 − 운영비 − 세금' : '직접 입력'
  if (WONF[k]) return won(Number(v) || 0)
  return String(v)
}

const same = (a: unknown, b: unknown) =>
  String(a == null ? '' : a) === String(b == null ? '' : b)

/* 팀원은 줄마다 본다. 한 사람의 금액이 바뀐 걸 「팀원이 바뀌었습니다」
   한 줄로 뭉뚱그리면 누구 돈이 움직였는지 알 수 없다. */
const MF: [keyof EventMember, string][] = [
  ['n', '이름'],
  ['pid', '명부 연결'],
  ['fix', '사례비'],
  ['w', '기존 참석 여부'],
  ['days', '정상 참석 일수'],
  ['d2', '부분 참석 일수'],
  ['d3', '예외적 지원 일수'],
  ['p', '사전 준비'],
  ['r', '당일 역할'],
  ['nowh', '원천세'],
]

function memberDiff(A: EventMember[], B: EventMember[]): DiffRow[] {
  const out: DiffRow[] = []
  const n = Math.max(A.length, B.length)
  for (let i = 0; i < n; i++) {
    const a = A[i] ?? null
    const b = B[i] ?? null
    if (!a && b) {
      out.push({ k: 'members', l: '팀원 추가', from: '—', to: String(b.n ?? '') })
      continue
    }
    if (a && !b) {
      out.push({ k: 'members', l: '팀원 삭제', from: String(a.n ?? ''), to: '—' })
      continue
    }
    if (!a || !b) continue
    const who = String(b.n ?? a.n ?? '').trim() || `팀원 ${i + 1}`
    for (const [f, label] of MF) {
      if (same(a[f], b[f])) continue
      /* 원천세를 껐다 켰다 하면 지급명세서에서 사람이 들어오고 나간다.
         돈이 움직이는 일이라 이력에 남겨야 한다. */
      const show = (v: unknown) => {
        if (f === 'nowh') return v ? '안 붙음' : '붙음'
        if (f === 'fix') return v === '' || v == null ? '비어 있음' : won(Number(v) || 0)
        return String(v == null || v === '' ? '비어 있음' : v)
      }
      out.push({ k: 'members', l: `${who} · ${label}`, from: show(a[f]), to: show(b[f]) })
    }
  }
  return out
}

export function evDiff(
  before: Partial<MbEvent> | null | undefined,
  after: Partial<MbEvent> | null | undefined,
): DiffRow[] {
  if (!before || !after) return []
  const out: DiffRow[] = []
  for (const k of Object.keys(EVF)) {
    const a = (before as Record<string, unknown>)[k]
    const b = (after as Record<string, unknown>)[k]
    /* 둘 다 없는 칸은 건드린 적이 없다. */
    if (a === undefined && b === undefined) continue
    if (same(a, b)) continue
    out.push({ k, l: EVF[k], from: evShow(k, a), to: evShow(k, b) })
  }
  return out.concat(memberDiff(before.members ?? [], after.members ?? []))
}

/** 이 변경에 돈이 끼어 있나. */
export function moneyHit(rows: DiffRow[]): boolean {
  return rows.some((r) => EVMONEY[r.k])
}

/** 한 줄로 읽는 변경 내역. 알림에 넣는다. */
export function diffLine(rows: DiffRow[]): string {
  return rows.map((r) => `${r.l} ${r.from} → ${r.to}`).join(' · ')
}
