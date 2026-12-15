import { useCallback, useEffect, useRef } from 'react'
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
      /* 알림 하나 못 보냈다고 결재가 안 된 것이 되면 안 된다.
         다만 아무 말 없이 삼키면 「알림이 안 뜬다」가 왜 그런지
         알 길이 없다 — 안 보낸 것인지, 보냈는데 막힌 것인지,
         보냈는데 안 보이는 것인지 구별이 안 된다. 콘솔에는 남긴다. */
      void put('notifs', newNotifId(), row).catch((e) => {
        console.warn('[알림] 못 보냈습니다', e)
      })
    },
    [uid],
  )
}

/* ── 새로 들어온 사람은 스스로를 알린다 ──
   옛 erp.html 은 처음 들어온 사람이 「○○ 님이 합류했습니다.
   역할을 지정해 주세요」를 모두에게 띄웠다. 옮겨 오면서 보내는
   쪽이 빠졌다 — 받는 쪽(Bell 의 roles 분기)만 남아서, 아무도
   보내지 않는 알림을 기다리는 코드가 되어 있었다.

   그동안 새로 가입한 사람은 아무 데도 안 뜨고, 역할이 없으니
   아무것도 못 한다. 본인은 빈 화면만 보고, 관리자는 누가 왔는지
   모른다. 둘 다 상대가 먼저 말해 주기를 기다린다.

   옛 코드는 members 행이 만들어진 지 14일이 넘으면 넘어갔는데,
   지금 members 에는 그 날짜가 없다. 대신 역할이 아직 없는
   사람만 알린다 — 알려야 할 것이 바로 그것이고, 쓰던 사람은
   역할이 있으니 뒤늦게 「합류했습니다」가 뜨지 않는다. */
export function useJoinAnnounce() {
  const { session } = useAuth()
  const uid = session?.user.id ?? ''
  const name = (session?.user.user_metadata?.name as string) || ''
  const { loading } = useCollection<Profile & { id: string }>('profiles')
  const mine = useDoc<Profile>('profiles', uid)
  const roles = useDoc<{ map?: Record<string, string> }>('config', 'roles')
  const notify = useNotify()
  const done = useRef(false)

  useEffect(() => {
    if (done.current || !uid || loading || mine) return
    /* 역할 설정을 아직 못 읽었으면 기다린다. 못 읽은 것을
       「없다」로 읽으면 쓰던 사람도 신규로 뜬다. */
    if (!roles) return
    done.current = true
    const at = new Date().toISOString()
    void put('profiles', uid, { avatar: '', joinedAt: at, notifReadAt: at, updatedAt: at })
      .then(() => {
        if (!(roles.map ?? {})[uid]) {
          notify('*', `${name || '새 사용자'} 님이 합류했습니다. 역할을 지정해 주세요.`, '', {
            v: 'roles',
            uid,
          })
        }
      })
      .catch(() => {})
  }, [uid, name, loading, mine, roles, notify])
}
