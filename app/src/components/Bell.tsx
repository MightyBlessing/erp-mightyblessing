/* ─── 종 ───
   상단 바 오른쪽. 안 읽은 알림 수를 머리에 달고, 누르면 목록이 열린다.
   열어두고 1.2초 뒤에 「읽음」으로 적는다 — 누르자마자 적으면 스치듯
   열었다 닫은 것까지 읽은 것이 된다. */

import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from './Icon'
import { useNotifs } from '../hooks/useNotif'
import { shortTime } from '../features/notif'
import { paths } from '../routes/paths'

export function Bell() {
  const nav = useNavigate()
  const { list, unread, readAt, markRead, prune } = useNotifs()
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!open) return
    timer.current = setTimeout(markRead, 1200)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [open, markRead])

  /* 오래된 줄은 열어본 사람이 치운다. 서버에 붙잡아 둘 일꾼이 없다. */
  useEffect(() => {
    if (open) prune()
  }, [open, prune])

  /* 바깥을 누르면 닫는다. 패널이 떠 있는 채로 화면을 옮겨 다니면
     어느 화면 것인지 알 수 없다. */
  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      const t = e.target as HTMLElement | null
      if (t?.closest('.bellpanel') || t?.closest('.bell')) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  return (
    <span className="bellwrap">
      <button
        type="button"
        className="bell"
        aria-expanded={open ? 'true' : 'false'}
        aria-label={'알림' + (unread ? ` ${unread}건` : '')}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="bell" />
        {unread ? <span className="dot">{unread > 99 ? '99+' : unread}</span> : null}
      </button>

      {open ? (
        <div className="bellpanel">
          <h3>
            알림
            {unread ? (
              <button type="button" onClick={markRead}>
                모두 읽음
              </button>
            ) : null}
          </h3>
          {!list.length ? (
            <div className="empty">아직 알림이 없습니다.</div>
          ) : (
            list.map((n) => (
              <button
                key={n.id}
                type="button"
                className={'nrow' + (String(n.at ?? '') > readAt ? ' unread' : '')}
                onClick={() => {
                  setOpen(false)
                  markRead()
                  if (n.doc) nav(paths.doc(n.doc))
                  else if (n.go?.v === 'roles') nav(paths.roles())
                  /* 정산으로 가는 길이 없었다. 눌러도 알림만 닫히고
                     아무 데도 안 갔다 — 읽고 나서 손으로 찾아가야 했다. */
                  else if (n.go?.v === 'settle' && n.go.uid) {
                    nav(paths.settle(n.go.uid))
                  } else if (n.go?.v === 'payroll') {
                    nav(paths.acct('payroll', { ym: n.go.uid }))
                  }
                }}
              >
                <span className="mark" />
                <span className="tx">
                  {n.text}
                  <span className="tm">{shortTime(n.at)}</span>
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </span>
  )
}
