import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Icon } from './Icon'
import { Bell } from './Bell'
import { SubNav } from './SubNav'
import { useAuth } from '../services/auth'
import { paths } from '../routes/paths'
import { useCollection, useLoadErrors } from '../hooks/useCollection'
import { useJoinAnnounce } from '../hooks/useNotif'
import type { MbDoc } from '../types/db'
import logo from '../assets/logo.png'

/* sub 는 하위 항목이 있는 메뉴다 (SubNav 와 짝이 맞아야 한다). */
const NAV = [
  { k: 'dash', t: '대시보드', to: paths.dash(), grp: '내 업무' },
  { k: 'docs', t: '전자결재', to: paths.docs(), sub: true },
  { k: 'acct', t: '회계·재무', to: paths.acct(), sub: true },
  { k: 'settle', t: '행사', to: paths.settles() },
  { k: 'report', t: '보고서', to: paths.report(), sub: true },
  { k: 'roles', t: '사용자·권한', to: paths.roles(), sub: true },
  { k: 'conf', t: '시스템 설정', to: paths.conf(), sub: true },
] as const

const TITLE: Record<string, string> = {
  dash: '대시보드',
  docs: '전자결재',
  acct: '회계·재무',
  settle: '행사',
  /* 탭이 둘(손익·원천세)인데 제목이 「손익 보고서」로 박혀 있었다.
     원천세 탭에서도 손익이라고 떠 있었다. */
  report: '보고서',
  roles: '사용자·권한',
  conf: '시스템 설정',
}

/** 주소의 첫 토막이 지금 보고 있는 큰 메뉴다.
 *  '/' 면 대시보드. 이제 자리를 기억해 둘 필요가 없다 —
 *  주소가 곧 자리라서 새로고침해도 그대로다. */
function sectionOf(pathname: string): string {
  const seg = pathname.split('/')[1]
  return seg || 'dash'
}

/* 띠에 적을 이름. collection 이름을 그대로 보여주면 「ledger 를
   못 읽었습니다」가 되어 아무도 못 알아본다. */
const COL_KO: Record<string, string> = {
  events: '행사',
  docs: '전자결재 문서',
  ledger: '장부',
  banks: '통장',
  people: '명부',
  approvals: '결재 기록',
  config: '설정',
  budgets: '예산',
  withholding: '원천세',
  profiles: '프로필',
  notifs: '알림',
  adv: '대신결제',
}

export function Shell() {
  /* 처음 들어온 사람은 여기서 자기를 알린다. 로그인한 뒤 어느
     화면으로 가든 이 껍데기는 지나가므로, 놓칠 자리가 없다. */
  useJoinAnnounce()
  const failed = useLoadErrors()
  const loc = useLocation()
  const section = sectionOf(loc.pathname)
  const { me, signOut } = useAuth()
  const { rows: docs } = useCollection<MbDoc>('docs')

  // 결재할 문서 수. 메뉴 옆 숫자는 이것 하나만 늘 보여준다.
  const todo = docs.filter((d) => d.status === 'progress').length

  /* 좁은 화면에서만 쓰는 여닫이. 넓은 화면에서는 단추가 안 보이고
     메뉴가 늘 펴져 있어 이 값이 아무 일도 하지 않는다. */
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className="shell">
      {open ? <div className="railshade" onClick={() => setOpen(false)} /> : null}
      <aside className={open ? 'rail open' : 'rail'}>
        <NavLink
          className="logo"
          to={paths.dash()}
          title="대시보드로"
          onClick={() => setOpen(false)}
        >
          <img src={logo} alt="마이티블레싱" />
          <small>업무관리시스템</small>
        </NavLink>

        <button
          type="button"
          className="menubtn"
          aria-expanded={open}
          aria-controls="nav"
          onClick={() => setOpen(!open)}
        >
          {open ? '닫기' : '메뉴'}
          {!open && todo ? <span className="badge">{todo}</span> : null}
        </button>

        <nav id="nav">
          {NAV.map((x) => (
            <div key={x.k}>
              {'grp' in x && x.grp ? <div className="navgrp">{x.grp}</div> : null}
              <NavLink
                to={x.to}
                end={x.k === 'dash'}
                aria-current={section === x.k ? 'true' : 'false'}
                /* 하위가 있으면 열어 둔다. 닫아 버리면 하위를 고르러
                   메뉴를 한 번 더 열어야 한다. */
                onClick={() => setOpen('sub' in x)}
              >
                <span className="ic">
                  <Icon name={x.k} />
                </span>
                {x.t}
                {x.k === 'docs' && todo ? <span className="badge">{todo}</span> : null}
              </NavLink>

              {/* 하위는 그 자리에 들어가 있을 때만 펼친다. 늘 펼쳐두면
                  메뉴가 길어져서 아래쪽 「시스템 설정」이 화면 밖으로 밀린다. */}
              {section === x.k ? (
                <div onClick={() => setOpen(false)}>
                  <SubNav section={x.k} />
                </div>
              ) : null}
            </div>
          ))}
        </nav>

        <div className="foot">
          정산 · 전자결재 · 회계
          <br />
          마이티블레싱
        </div>
      </aside>

      <div className="main">
        <div className="bar">
          <h1 id="ptitle">{TITLE[section] ?? '업무관리시스템'}</h1>
          <Bell />
          <span className="who">
            {me?.name || me?.email || ''}
            <button
              type="button"
              className="btn sm"
              style={{ marginLeft: 6 }}
              onClick={() => void signOut()}
            >
              로그아웃
            </button>
          </span>
        </div>
        <div className="page">
          {/* 못 읽은 것이 있으면 어느 화면에서든 한 번은 보인다.
              빈 목록과 못 읽은 목록은 화면에서 똑같이 생겼다 —
              장부가 비어 보이면 다시 넣게 되고, 잔액은 0 이 된다. */}
          {failed.length ? (
            <div className="note n-bad" style={{ marginBottom: 12 }}>
              {failed.map((c) => COL_KO[c] ?? c).join(', ')}을(를) 못 읽었습니다. 지금
              보이는 숫자는 모자랄 수 있습니다 — 새로고침해 주세요.
            </div>
          ) : null}
          <Outlet />
        </div>
      </div>
    </div>
  )
}
