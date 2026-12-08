import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Icon } from './Icon'
import { Bell } from './Bell'
import { useAuth } from '../services/auth'
import { paths, docTabs, type DocTab } from '../routes/paths'
import { useCollection } from '../hooks/useCollection'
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

const DOC_TAB_LABEL: Record<DocTab, string> = {
  new: '문서 작성',
  mine: '내 문서',
  todo: '결재할 문서',
  progress: '진행 중',
  approved: '승인 완료',
  rejected: '반려',
  all: '전체',
}

const TITLE: Record<string, string> = {
  dash: '대시보드',
  docs: '전자결재',
  acct: '회계·재무',
  settle: '행사',
  report: '손익 보고서',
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
              {x.k === 'docs' && section === 'docs' ? (
                <div className="navsub">
                  {docTabs.map((t) => (
                    <NavLink
                      key={t}
                      to={paths.docs(t)}
                      aria-current={
                        loc.pathname === `/docs/${t}` ? 'true' : 'false'
                      }
                    >
                      {DOC_TAB_LABEL[t]}
                    </NavLink>
                  ))}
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
          <Outlet />
        </div>
      </div>
    </div>
  )
}
