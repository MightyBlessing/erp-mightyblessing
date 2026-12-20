import { Navigate, useParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useRoles } from '../hooks/useOrg'
import { acctTabs, paths, type AcctTab } from '../routes/paths'
import { PayTab } from '../features/acct/PayTab'
import { PayrollTab } from '../features/payroll/PayrollTab'
import { SpendTab } from '../features/acct/SpendTab'
import { BookTab } from '../features/acct/BookTab'
import { EvPlTab } from '../features/acct/EvPlTab'
import { AdvTab } from '../features/acct/AdvTab'
import { BudgetTab } from '../features/acct/BudgetTab'
import { BanksTab } from '../features/acct/BanksTab'
import { ImportTab } from '../features/acct/ImportTab'

export function AcctPage() {
  const { tab } = useParams<{ tab: string }>()
  const { session, me } = useAuth()
  const roles = useRoles()
  const t = tab as AcctTab
  const ok = (acctTabs as readonly string[]).includes(tab ?? '')

  /* 장부를 고칠 수 있는 사람은 회계·대표와 관리자다.
     대표가 빠져 있었다. 결재는 대표가 마지막에 하는데 정작 장부에는
     손을 못 댔다 — 숫자가 틀린 걸 찾아낸 사람이 고칠 수 없는 구조였다. */
  const uid = session?.user.id ?? ''
  const role = roles[uid]
  const canEdit = role === 'accounting' || role === 'ceo' || me?.role === 'admin'

  if (!ok) return <Navigate to={paths.acct()} replace />

  return (
    <div className="stack">
      {t === 'pay' ? <PayTab /> : null}
      {t === 'payroll' ? <PayrollTab canEdit={canEdit} /> : null}
      {t === 'spend' ? <SpendTab /> : null}
      {t === 'book' ? <BookTab canEdit={canEdit} /> : null}
      {t === 'evpl' ? <EvPlTab /> : null}
      {t === 'adv' ? <AdvTab canEdit={canEdit} /> : null}
      {t === 'budget' ? <BudgetTab canEdit={canEdit} /> : null}
      {t === 'banks' ? <BanksTab canEdit={canEdit} /> : null}
      {t === 'import' ? <ImportTab canEdit={canEdit} /> : null}
    </div>
  )
}
