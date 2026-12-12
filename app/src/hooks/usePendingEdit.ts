/* ─── 치는 동안은 손에 들고, 손을 떼면 보낸다 ───
   정산 화면은 칸이 많고 전부 그 자리에서 저장된다. 글자 하나마다
   DB 로 보내면 「에버랜드 크리스마스」를 치는 동안 열 번 넘게 왕복한다.
   느린 것도 문제지만, 보낸 것들이 서로 엇갈려 도착하면 마지막에
   도착한 옛 글자가 새 글자를 덮어쓴다.

   옛 erp.html 도 같은 이유로 700ms 를 기다렸다 보냈다 (touch/flush).

   기다리는 동안 화면이 멈춰 보이면 안 되니, 아직 안 보낸 것(pending)은
   들고 있다가 원래 값 위에 덮어서 보여준다.

   화면을 떠날 때는 기다리지 않고 바로 보낸다 — 마지막에 친 글자가
   사라지는 게 제일 나쁘다. */

import { useCallback, useEffect, useRef, useState } from 'react'

export function usePendingEdit<T extends object>(
  onFlush: (part: Partial<T>) => Promise<void>,
  ms = 700,
) {
  const [pending, setPending] = useState<Partial<T>>({})
  const pendRef = useRef<Partial<T>>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 첫 입력 당시의 문서와 버전을 유지한다.
  const fnRef = useRef(onFlush)

  const saving = useRef<Promise<void> | null>(null)
  const failed = useRef<unknown>(null)
  const flush = useCallback(async function save(): Promise<void> {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    while (saving.current) await saving.current
    if (failed.current) throw failed.current
    const part = pendRef.current
    if (!Object.keys(part).length) return
    pendRef.current = {}
    setPending({})
    saving.current = fnRef.current(part)
    try {
      await saving.current
    } catch (error) {
      failed.current = error
      throw error
    } finally {
      saving.current = null
    }
    if (Object.keys(pendRef.current).length) await save()
  }, [])

  // 자동 저장 오류는 화면에 표시하고, 상신 시에는 호출자에게도 전달한다.
  const autoSave = useCallback(() => {
    void flush().catch(() => {})
  }, [flush])

  const edit = useCallback(
    (part: Partial<T>) => {
      failed.current = null
      if (!Object.keys(pendRef.current).length) fnRef.current = onFlush
      pendRef.current = { ...pendRef.current, ...part }
      setPending(pendRef.current)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(autoSave, ms)
    },
    [autoSave, ms, onFlush],
  )

  useEffect(() => autoSave, [autoSave])

  return { pending, edit, flush }
}
