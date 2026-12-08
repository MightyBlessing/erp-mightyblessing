import { useCallback } from 'react'
import { useAuth } from '../services/auth'
import { useCollection, useDoc } from './useCollection'
import { put, patch, remove } from '../services/docs'
import {
  newNotifId,
  notifsFor,
  recipients,
  staleNotifs,
  unreadCount,
  type NotifGo,
  type NotifRow,
  type Profile,
} from '../features/notif'

/** 내 프로필 한 장. 알림 읽은 시각과 프로필 사진이 들어 있다. */
export function useMyProfile(): {
  profile: Profile
  loaded: boolean
  save: (p: Partial<Profile>) => Promise<void>
} {
  const { session } = useAuth()
  const uid = session?.user.id ?? ''
  const { loading } = useCollection<Profile & { id: string }>('profiles')
  const row = useDoc<Profile>('profiles', uid)

  const save = useCallback(
    async (p: Partial<Profile>) => {
      if (!uid) return
      /* 아직 내 행을 못 받았으면 쓰지 않는다. 지금 쓰면 남아 있던
         프로필 사진이나 읽은 시각이 통째로 날아간다. */
      if (loading) throw new Error('잠시 뒤에 다시 눌러주세요')
      await patch<Profile>('profiles', uid, { ...p, updatedAt: new Date().toISOString() })
    },
    [uid, loading],
  )

  return { profile: row ?? {}, loaded: !loading, save }
}

/** 종 아이콘이 쓰는 것 전부. */
export function useNotifs() {
  const { session } = useAuth()
  const uid = session?.user.id ?? ''
  const { rows } = useCollection<NotifRow>('notifs')
  const { profile, save } = useMyProfile()
  const readAt = profile.notifReadAt ?? ''

  const list = notifsFor(rows, uid)
  const unread = unreadCount(rows, uid, readAt)

  const markRead = useCallback(() => {
    void save({ notifReadAt: new Date().toISOString() }).catch(() => {
      /* 읽음 표시 하나 못 남겼다고 할 일이 막히면 안 된다 */
    })
  }, [save])

  /* 90일이 지난 줄은 조용히 치운다. 열어본 사람이 치운다 — 서버에
     붙잡아 둘 일꾼이 없다. */
  const prune = useCallback(() => {
    for (const id of staleNotifs(rows)) void remove('notifs', id).catch(() => {})
  }, [rows])

  return { list, unread, readAt, markRead, prune }
}

/** 알림 보내기. 돌려주는 함수는 내 uid 를 들고 있다. */
export function useNotify() {
  const { session } = useAuth()
  const uid = session?.user.id ?? ''
  return useCallback(
    (to: string[] | '*', text: string, docId = '', go?: NotifGo) => {
      if (!uid) return
      const list = recipients(to, uid)
      if (!list) return
      const row: Omit<NotifRow, 'id'> = {
        to: list,
        text,
        doc: docId,
        by: uid,
        at: new Date().toISOString(),
      }
      if (go) row.go = go
      /* 알림 하나 못 보냈다고 결재가 안 된 것이 되면 안 된다. */
      void put('notifs', newNotifId(), row).catch(() => {})
    },
    [uid],
  )
}
