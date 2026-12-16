import { createBrowserRouter, Navigate } from 'react-router-dom'
import { Shell } from '../components/Shell'
import { RequireAuth } from './RequireAuth'
import { LoginPage } from '../pages/LoginPage'
import { DashPage } from '../pages/DashPage'
import { DocListPage } from '../pages/DocListPage'
import { DocPage } from '../pages/DocPage'
import { SettleListPage } from '../pages/SettleListPage'
import { SettlePage } from '../pages/SettlePage'
import { AcctPage } from '../pages/AcctPage'
import { ReportPage } from '../pages/ReportPage'
import { PeoplePage } from '../pages/PeoplePage'
import { RolesPage } from '../pages/RolesPage'
import { ConfPage } from '../pages/ConfPage'
import { NotFoundPage } from '../pages/NotFoundPage'

/* 화면 하나에 주소 하나. 주소를 열면 그 화면이 뜨고,
   화면을 옮기면 주소가 따라 바뀐다. 새로고침·뒤로가기·
   탭 여러 개·링크 보내기가 전부 여기서 나온다. */
export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: (
      <RequireAuth>
        <Shell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <DashPage /> },

      { path: 'docs', element: <Navigate to="/docs/mine" replace /> },
      { path: 'docs/d/:id', element: <DocPage /> },
      { path: 'docs/d/:id/edit', element: <DocPage edit /> },
      { path: 'docs/:tab', element: <DocListPage /> },

      { path: 'settle', element: <SettleListPage /> },
      { path: 'settle/:id', element: <SettlePage /> },

      { path: 'acct', element: <Navigate to="/acct/spend" replace /> },
      { path: 'acct/:tab', element: <AcctPage /> },

      { path: 'report', element: <Navigate to="/report/pl" replace /> },
      { path: 'report/:tab', element: <ReportPage /> },

      { path: 'roles', element: <RolesPage /> },
      { path: 'roles/people', element: <PeoplePage /> },

      { path: 'conf', element: <Navigate to="/conf/org" replace /> },
      { path: 'conf/:tab', element: <ConfPage /> },

      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
