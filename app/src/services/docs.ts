import { sb } from './supabase'
import { isDemo, demoData } from './demo'
import type { Collection } from '../types/db'

/* docs 테이블 하나에 모든 자료가 들어간다 — collection / id / data(jsonb).
   기존 erp.html 과 똑같은 계약이라 두 버전이 같은 DB를 함께 봐도 괜찮다.

   한 collection 을 처음 보는 사람이 생기면 통째로 한 번 읽어 와서
   메모리에 들고 있고, 그 뒤로는 realtime 으로 들어오는 변경만 반영한다.
   화면마다 따로 읽지 않으니 탭을 옮겨 다녀도 다시 부르지 않는다. */

type Row = Record<string, unknown> & { id: string }
type Listener = () => void

const cache = new Map<Collection, Map<string, Row>>()
const listeners = new Map<Collection, Set<Listener>>()
const loading = new Set<Collection>()
const loaded = new Set<Collection>()
const errors = new Map<Collection, string>()

/* ── 못 읽었으면 어디선가는 말해야 한다 ──
   읽기가 실패하면 그 collection 의 error 에 적히는데, 그걸 보는
   화면은 예순여섯 곳 중 한 곳뿐이었다. 나머지는 빈 목록을 그린다 —
   「거래가 없습니다」와 「거래를 못 읽었습니다」가 같은 얼굴이다.
   장부가 비어 보이면 다시 넣게 되고, 잔액은 0 으로 읽힌다.

   그래서 collection 과 상관없이 듣는 자리를 둔다. 껍데기가 이걸
   듣고 띠를 띄운다. 어느 화면에 있든 한 번은 눈에 걸린다. */
const anyListeners = new Set<Listener>()

export function subscribeAny(fn: Listener): () => void {
  anyListeners.add(fn)
  return () => {
    anyListeners.delete(fn)
  }
}

/** 지금 못 읽고 있는 것들. 없으면 빈 배열이다. */
let failedSnap: string[] = []

export function failedCols(): string[] {
  return failedSnap
}

function refreshFailed() {
  const now = [...errors.keys()].sort()
  /* 같은 내용이면 같은 배열을 돌려줘야 리액트가 덜 그린다. */
  if (now.length === failedSnap.length && now.every((c, i) => c === failedSnap[i])) return
  failedSnap = now
}

function fire(col: Collection) {
  refreshFailed()
  anyListeners.forEach((fn) => {
    try {
      fn()
    } catch {
      /* 한 곳이 터져도 나머지는 계속 받는다 */
    }
  })
  listeners.get(col)?.forEach((fn) => {
    try {
      fn()
    } catch {
      /* 구독자 하나가 터져도 나머지는 계속 받아야 한다 */
    }
  })
}

/* ── 처음 읽어오는 동안 들어온 고침은 따로 들고 있는다 ──
   읽어오기는 왕복이 한 번 있다. 그 사이에 누가 저장을 하면,
   먼저 떠난 읽기가 나중에 도착해서 방금 저장한 줄을 통째로 덮는다.
   DB 에는 들어갔는데 화면에서만 사라진다 — 새로고침해야 보인다.
   realtime 도 못 살린다. 아직 안 읽어온 collection 의 알림은
   반쪽이라 버리게 돼 있기 때문이다.

   그래서 읽어오는 중에 고친 줄은 여기 적어 뒀다가, 읽기가 도착한
   뒤 그 위에 다시 얹는다. null 은 「그 사이에 지웠다」는 뜻이다. */
const midLoad = new Map<Collection, Map<string, Row | null>>()

function noteMidLoad(col: Collection, id: string, row: Row | null) {
  if (loaded.has(col)) return
  let m = midLoad.get(col)
  if (!m) {
    m = new Map()
    midLoad.set(col, m)
  }
  m.set(id, row)
}

/** 읽어온 결과 위에, 읽는 동안 고친 줄을 다시 얹는다. */
function applyMidLoad(col: Collection, m: Map<string, Row>) {
  const held = midLoad.get(col)
  if (!held) return
  for (const [id, row] of held) {
    if (row) m.set(id, row)
    else m.delete(id)
  }
  midLoad.delete(col)
}

/* ── 끊겼던 동안 놓친 것을 따라잡는다 ──
   읽기는 collection 마다 딱 한 번 일어나고, 그 뒤로는 realtime 이
   유일한 갱신 길이다. 그런데 그 연결은 끊긴다 — 노트북을 덮거나,
   네트워크가 바뀌거나, 탭을 오래 묻어 두면 조용히 죽는다. 되살리는
   길이 없어서 화면은 그대로 선 채 낡아 간다.

   결재가 바로 그 화면이다. 대표가 화면을 열어 둔 사이 팀원이 확인을
   눌러도 안 들어오고, 「아직 확인 안 한 사람」 명단이 낡은 채로
   결재 기록에 박힌다. 실제로 22시 28분에 찍힌 확인이 22시 31분
   기록에 미확인으로 남아 있었다.

   그래서 다시 읽을 길을 둔다. 탭이 다시 보일 때와 연결이 새로
   붙을 때 — 사람이 돌아오는 그 순간이 가장 낡아 있는 때다. */
function reloadLoaded() {
  if (isDemo || !sb) return
  for (const col of [...loaded]) {
    loaded.delete(col)
    loadCol(col)
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reloadLoaded()
  })
}

function loadCol(col: Collection) {
  if (loading.has(col) || loaded.has(col)) return
  if (isDemo) {
    const m = new Map<string, Row>()
    for (const [id, data] of Object.entries(demoData[col] ?? {})) {
      m.set(id, { ...(data as object), id } as Row)
    }
    applyMidLoad(col, m)
    cache.set(col, m)
    loaded.add(col)
    fire(col)
    return
  }
  if (!sb) return
  loading.add(col)
  void readAll(col)
    .then((m) => {
      loading.delete(col)
      errors.delete(col)
      applyMidLoad(col, m)
      cache.set(col, m)
      loaded.add(col)
      fire(col)
    })
    .catch((e: Error) => {
      loading.delete(col)
      errors.set(col, e.message)
      fire(col)
    })
}

/* ── 천 줄에서 잘린다 ──
   한 번에 다 달라고만 하면 Supabase 는 천 줄까지만 주고 입을 닫는다.
   오류도 안 난다 — 그냥 뒷부분이 없는 채로 온다. 장부가 그 턱밑까지
   차 있었다. 천한 줄째부터는 화면에서 사라지는데, 사라졌다는 말도
   어디에도 안 나오니 맞춰 보기 전에는 모른다.

   그래서 천 줄씩 끊어서 끝까지 받아 온다. 덜 온 쪽이 마지막이다. */
const PAGE = 1000

async function readAll(col: Collection): Promise<Map<string, Row>> {
  const m = new Map<string, Row>()
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb!
      .from('docs')
      .select('id,data')
      .eq('collection', col)
      .range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    for (const row of data ?? []) {
      m.set(row.id as string, { ...(row.data as object), id: row.id } as Row)
    }
    if ((data ?? []).length < PAGE) return m
  }
}

/* 변경 알림은 테이블 전체로 한 번만 받고, 들어온 줄의 collection 을 보고
   해당 구독자들만 깨운다. 화면 수만큼 채널을 열면 연결이 금방 바닥난다. */
let channelUp = false
let seenSubscribed = false
function ensureChannel() {
  if (channelUp || !sb || isDemo) return
  channelUp = true
  sb.channel('mb-docs')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'docs' },
      (p) => {
        const row = (p.new ?? p.old) as { collection?: Collection; id?: string } | null
        const col = row?.collection
        const id = row?.id
        if (!col || !id) return
        // 아직 안 읽어온 collection 이면 지금 반영해봐야 반쪽이다. 그냥 둔다.
        if (!loaded.has(col)) return
        withRow(
          col,
          id,
          p.eventType === 'DELETE'
            ? null
            : ({ ...((p.new as { data: object }).data as object), id } as Row),
        )
        fire(col)
      },
    )
    .subscribe((status) => {
      /* 다시 붙었다는 것은 끊겨 있었다는 뜻이다. 그동안 들어온
         변경은 아무도 안 받았으니 처음부터 다시 읽는다. */
      if (status === 'SUBSCRIBED' && seenSubscribed) reloadLoaded()
      if (status === 'SUBSCRIBED') seenSubscribed = true
    })
}

/* ── 고칠 때는 Map 을 통째로 새로 만든다 ──
   예전에는 들고 있던 Map 을 제자리에서 고쳤다. 그러면 getSnapshot 의
   byId 가 고치기 전과 똑같은 물건이라, 리액트가 「바뀐 게 없다」고
   보고 화면을 다시 안 그린다. 저장은 됐는데 화면만 그대로였다 —
   결재선에 사람을 넣어도 아무 일도 안 일어나는 것처럼 보인다.
   돈이 걸린 화면에서 이건 「눌렀는데 안 된 줄 알고 또 누르게」 만든다. */
function withRow(col: Collection, id: string, row: Row | null): Map<string, Row> {
  const m = new Map(cache.get(col) ?? [])
  if (row) m.set(id, row)
  else m.delete(id)
  cache.set(col, m)
  noteMidLoad(col, id, row)
  return m
}

export interface ColState<T> {
  rows: T[]
  byId: Map<string, T>
  loading: boolean
  error: string | null
}

/** useSyncExternalStore 가 쓸 수 있도록 같은 collection 은 같은 객체를 돌려준다. */
const snapshots = new Map<Collection, ColState<never>>()

/* 아직 안 읽어온 collection 은 늘 이 한 장을 돌려준다.
   여기서 new Map() 을 만들면 호출할 때마다 다른 객체가 나와서
   리액트가 「자료가 또 바뀌었다」고 보고 끝없이 다시 그린다. */
const EMPTY = new Map<string, never>()

export function getSnapshot<T>(col: Collection): ColState<T> {
  const m = (cache.get(col) ?? EMPTY) as Map<string, T>
  const prev = snapshots.get(col) as ColState<T> | undefined
  const isLoading = !loaded.has(col)
  const error = errors.get(col) ?? null
  if (
    prev &&
    prev.byId === m &&
    prev.loading === isLoading &&
    prev.error === error
  ) {
    return prev
  }
  const next: ColState<T> = {
    rows: [...m.values()],
    byId: m,
    loading: isLoading,
    error,
  }
  snapshots.set(col, next as ColState<never>)
  return next
}

export function subscribe(col: Collection, fn: Listener): () => void {
  ensureChannel()
  let set = listeners.get(col)
  if (!set) {
    set = new Set()
    listeners.set(col, set)
  }
  set.add(fn)
  loadCol(col)
  return () => {
    set!.delete(fn)
  }
}

/* ── 쓰기 ──
   화면이 바로 바뀌도록 메모리를 먼저 고치고 DB 로 보낸다.
   실패하면 되돌리고 던진다. 돈이 걸린 화면이라
   "저장된 척" 남아 있는 게 제일 위험하다. */

export async function put<T extends object>(
  col: Collection,
  id: string,
  data: T,
): Promise<void> {
  if (isDemo) {
    withRow(col, id, { ...(data as object), id } as Row)
    fire(col)
    return
  }
  if (!sb) throw new Error('슈파베이스 설정이 없습니다')
  const before = cache.get(col)?.get(id) ?? null
  withRow(col, id, { ...(data as object), id } as Row)
  fire(col)
  const { error } = await sb.from('docs').upsert({
    collection: col,
    id,
    data,
    updated_at: new Date().toISOString(),
  })
  if (error) {
    withRow(col, id, before)
    fire(col)
    throw error
  }
}

export async function patch<T extends object>(
  col: Collection,
  id: string,
  part: Partial<T>,
): Promise<void> {
  const cur = (cache.get(col)?.get(id) ?? {}) as T
  const { id: _drop, ...rest } = { ...cur, ...part } as T & { id?: string }
  void _drop
  await put(col, id, rest as T)
}

export async function remove(col: Collection, id: string): Promise<void> {
  if (isDemo) {
    withRow(col, id, null)
    fire(col)
    return
  }
  if (!sb) throw new Error('슈파베이스 설정이 없습니다')
  const before = cache.get(col)?.get(id) ?? null
  withRow(col, id, null)
  fire(col)
  const { error } = await sb.from('docs').delete().eq('collection', col).eq('id', id)
  if (error) {
    withRow(col, id, before)
    fire(col)
    throw error
  }
}

export function newId(prefix = 'd'): string {
  return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36)
}
