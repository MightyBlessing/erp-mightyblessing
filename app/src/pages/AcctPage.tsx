import { Navigate, NavLink, useParams } from 'react-router-dom'
import { useAuth } from '../services/auth'
import { useRoles } from '../hooks/useOrg'
import { useCollection } from '../hooks/useCollection'
import { acctTabs, paths, type AcctTab } from '../routes/paths'
import { PayTab } from '../features/acct/PayTab'
import { SpendTab } from '../features/acct/SpendTab'
import { BookTab } from '../features/acct/BookTab'
import { EvPlTab } from '../features/acct/EvPlTab'
import { AdvTab } from '../features/acct/AdvTab'
import { BudgetTab } from '../features/acct/BudgetTab'
import { BanksTab } from '../features/acct/BanksTab'
import type { LedRowFull } from '../features/acct/ledger'
import type { Adv } from '../features/acct/adv'
import type { Bank } from '../types/db'

const LABEL: Record<AcctTab, string> = {
  pay: '지급',
  spend: '지출 현황',
  book: '장부',
  evpl: '행사별',
  adv: '대신결제',
  budget: '예산',
  banks: '통장',
}

export function AcctPage() {
  const { tab } = useParams<{ tab: string }>()
  const { session, me } = useAuth()
  const roles = useRoles()
  const { rows: ledger } = useCollection<LedRowFull>('ledger')
  const { rows: adv } = useCollection<Adv>('adv')
  const { rows: banks } = useCollection<Bank>('banks')

  const t = tab as AcctTab
  const ok = (acctTabs as readonly string[]).includes(tab ?? '')

  /* 장부를 고칠 수 있는 사람은 회계 역할과 관리자다. */
  const uid = session?.user.id ?? ''
  const canEdit = roles[uid] === 'accounting' || me?.role === 'admin'

  const count: Partial<Record<AcctTab, number>> = {
    book: ledger.length,
    adv: adv.filter((a) => a.state !== 'done').length,
    banks: banks.length,
  }

  if (!ok) return <Navigate to={paths.acct()} replace />

  return (
    <div className="stack">
      <div className="tabs" style={{ margin: '0 0 14px' }}>
        {acctTabs.map((k) => (
          <NavLink key={k} to={paths.acct(k)} aria-pressed={t === k ? 'true' : 'false'}>
            {LABEL[k]}
            {count[k] ? <span className="n">{count[k]}</span> : null}
          </NavLink>
        ))}
      </div>

      {t === 'pay' ? <PayTab /> : null}
      {t === 'spend' ? <SpendTab /> : null}
      {t === 'book' ? <BookTab canEdit={canEdit} /> : null}
      {t === 'evpl' ? <EvPlTab /> : null}
      {t === 'adv' ? <AdvTab canEdit={canEdit} /> : null}
      {t === 'budget' ? <BudgetTab canEdit={canEdit} /> : null}
      {t === 'banks' ? <BanksTab canEdit={canEdit} /> : null}
    </div>
  )
}
