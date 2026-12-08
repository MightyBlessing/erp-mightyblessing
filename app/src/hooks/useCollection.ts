import { useSyncExternalStore, useCallback } from 'react'
import { getSnapshot, subscribe, type ColState } from '../services/docs'
import type { Collection } from '../types/db'

/** docs 테이블의 한 collection 을 구독한다. 같은 collection 을
 *  여러 화면이 불러도 읽기는 한 번만 일어난다. */
export function useCollection<T>(col: Collection): ColState<T> {
  const sub = useCallback((fn: () => void) => subscribe(col, fn), [col])
  const snap = useCallback(() => getSnapshot<T>(col), [col])
  return useSyncExternalStore(sub, snap, snap)
}

/** 그 collection 에서 id 하나만. 없으면 undefined. */
export function useDoc<T>(col: Collection, id: string | undefined): T | undefined {
  const { byId } = useCollection<T>(col)
  return id ? byId.get(id) : undefined
}
