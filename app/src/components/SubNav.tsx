import { NavLink, useLocation } from 'react-router-dom'
import { useCollection } from '../hooks/useCollection'
import {
  paths,
  docTabs, docTabLabel,
  acctTabs, acctTabLabel,
  reportTabs, reportTabLabel,
  confTabs, confTabLabel,
} from '../routes/paths'
import type { LedRowFull } from '../features/acct/ledger'
import type { Adv } from '../features/acct/adv'
import type { Bank } from '../types/db'

/* ── 왼쪽 메뉴의 하위 항목 ──
   예전에는 전자결재에만 붙어 있었다. 회계·재무는 탭이 일곱 개인데
   왼쪽에서는 아무것도 안 내려오고, 화면 안에만 탭 줄이 따로 있었다.
   같은 자리를 고르는 길이 메뉴마다 다르면 「여긴 왜 안 되지」가 된다.

   이제 탭이 있는 메뉴는 전부 왼쪽에서 펼친다. 화면 안에 있던 탭 줄은
   걷어냈다 — 같은 것을 두 군데 두면 둘이 서로 어긋나는 날이 온다. */

interface Item {
  to: string
  label: string
  /** 옆에 붙는 숫자. 0 이면 안 붙인다. */
  n?: number
}

function Row({ items }: { items: Item[] }) {
  const loc = useLocation()
  const here = loc.pathname
  return (
    <div className="navsub">
      {items.map((it) => (
        <NavLink
          key={it.to}
          to={it.to}
          /* 주소에 ?month=… 같은 게 붙어 있어도 같은 탭이다.
             to 를 통째로 비교하면 걸러진 화면에서 표시가 꺼진다. */
          aria-current={here === it.to.split('?')[0] ? 'true' : 'false'}
        >
          {it.label}
          {it.n ? <span className="subn">{it.n}</span> : null}
        </NavLink>
      ))}
    </div>
  )
}

function DocsSub() {
  return (
    <Row
      items={docTabs.map((t) => ({ to: paths.docs(t), label: docTabLabel[t] }))}
    />
  )
}

/* 숫자를 붙이려면 장부·대신결제·통장을 읽어야 한다. 그래서 이 묶음을
   따로 뒀다 — 회계·재무에 들어가 있을 때만 그려지므로, 대시보드만
   보는 사람은 이 세 가지를 읽지 않는다. */
function AcctSub() {
  const { rows: ledger } = useCollection<LedRowFull>('ledger')
  const { rows: adv } = useCollection<Adv>('adv')
  const { rows: banks } = useCollection<Bank>('banks')

  const n: Partial<Record<(typeof acctTabs)[number], number>> = {
    book: ledger.length,
    adv: adv.filter((a) => a.state !== 'done').length,
    banks: banks.length,
  }

  return (
    <Row
      items={acctTabs.map((t) => ({
        to: paths.acct(t),
        label: acctTabLabel[t],
        n: n[t],
      }))}
    />
  )
}

function ReportSub() {
  return (
    <Row
      items={reportTabs.map((t) => ({ to: paths.report(t), label: reportTabLabel[t] }))}
    />
  )
}

function ConfSub() {
  return (
    <Row items={confTabs.map((t) => ({ to: paths.conf(t), label: confTabLabel[t] }))} />
  )
}

/** 지금 보고 있는 큰 메뉴의 하위 항목. 하위가 없는 메뉴면 아무것도 안 그린다. */
export function SubNav({ section }: { section: string }) {
  if (section === 'docs') return <DocsSub />
  if (section === 'acct') return <AcctSub />
  if (section === 'report') return <ReportSub />
  if (section === 'conf') return <ConfSub />
  return null
}
