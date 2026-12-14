import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Icon } from './Icon'
import { Bell } from './Bell'
import { SubNav } from './SubNav'
import { useAuth } from '../services/auth'
import { paths } from '../routes/paths'
import { useCollection } from '../hooks/useCollection'
import { useJoinAnnounce } from '../hooks/useNotif'
import type { MbDoc } from '../types/db'
import logo from '../assets/logo.png'

const NAV = [
  { k: 'dash', t: '대시보드', to: paths.dash(), grp: '내 업무' },
  { k: 'docs', t: '전자결재', to: paths.docs() },
  { k: 'acct', t: '회계·재무', to: paths.acct() },
  { k: 'settle', t: '행사', to: paths.settles() },
  { k: 'report', t: '보고서', to: paths.report() },
  { k: 'roles', t: '사용자·권한', to: paths.roles() },
  { k: 'conf', t: '시스템 설정', to: paths.conf() },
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

export function Shell() {
  /* 처음 들어온 사람은 여기서 자기를 알린다. 로그인한 뒤 어느
     화면으로 가든 이 껍데기는 지나가므로, 놓칠 자리가 없다. */
  useJoinAnnounce()
  const loc = useLocation()
  const section = sectionOf(loc.pathname)
  const { me, signOut } = useAuth()
  const { rows: docs } = useCollection<MbDoc>('docs')

  // 결재할 문서 수. 메뉴 옆 숫자는 이것 하나만 늘 보여준다.
  const todo = docs.filter((d) => d.status === 'progress').length

  return (
    <div className="shell">
      <aside className="rail">
        <NavLink className="logo" to={paths.dash()} title="대시보드로">
          <img src={logo} alt="마이티블레싱" />
          <small>업무관리시스템</small>
        </NavLink>

        <nav id="nav">
          {NAV.map((x) => (
            <div key={x.k}>
              {'grp' in x && x.grp ? <div className="navgrp">{x.grp}</div> : null}
              <NavLink
                to={x.to}
                end={x.k === 'dash'}
                aria-current={section === x.k ? 'true' : 'false'}
              >
                <span className="ic">
                  <Icon name={x.k} />
                </span>
                {x.t}
                {x.k === 'docs' && todo ? <span className="badge">{todo}</span> : null}
              </NavLink>

              {/* 하위는 그 자리에 들어가 있을 때만 펼친다. 늘 펼쳐두면
                  메뉴가 길어져서 아래쪽 「시스템 설정」이 화면 밖으로 밀린다. */}
              {section === x.k ? <SubNav section={x.k} /> : null}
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
          <Outlet />
        </div>
      </div>
    </div>
  )
}
