import { useSyncExternalStore, useCallback } from 'react'
import {
  failedCols,
  getSnapshot,
  subscribe,
  subscribeAny,
  type ColState,
} from '../services/docs'
import type { Collection } from '../types/db'

/** docs 테이블의 한 collection 을 구독한다. 같은 collection 을
 *  여러 화면이 불러도 읽기는 한 번만 일어난다. */
export function useCollection<T>(col: Collection): ColState<T> {
  const sub = useCallback((fn: () => void) => subscribe(col, fn), [col])
  const snap = useCallback(() => getSnapshot<T>(col), [col])
  return useSyncExternalStore(sub, snap, snap)
}

/* ── 못 읽은 것이 있으면 알려준다 ──
   화면마다 error 를 받아 보게 해 두었는데 실제로 보는 곳은 한
   곳뿐이었다. 나머지 화면은 못 읽은 것을 「없는 것」으로 그린다.
   껍데기가 이걸 듣고 한 번 띠를 띄운다. */
export function useLoadErrors(): string[] {
  return useSyncExternalStore(subscribeAny, failedCols, failedCols)
}

/** 그 collection 에서 id 하나만. 없으면 undefined. */
export function useDoc<T>(col: Collection, id: string | undefined): T | undefined {
  const { byId } = useCollection<T>(col)
  return id ? byId.get(id) : undefined
}
