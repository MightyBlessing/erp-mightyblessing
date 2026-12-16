import { NavLink, useLocation, useSearchParams } from 'react-router-dom'
import { useCollection } from '../hooks/useCollection'
import {
  paths,
  docTabs, docTabLabel,
  acctTabs, acctTabLabel,
  reportTabs, reportTabLabel,
  confTabs, confTabLabel,
  roleTabs, roleTabLabel,
} from '../routes/paths'
import type { Adv } from '../features/acct/adv'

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

/* 옆에 붙는 숫자는 「처리할 게 몇 건」일 때만 단다.
   한때 장부에 754, 통장에 3 이 붙어 있었다. 그냥 몇 줄 있냐는 숫자인데
   대신결제의 밀린 건수와 똑같이 생겨서, 가서 봐야 할 일처럼 보였다.
   세어서 알려줄 가치가 있는 건 아직 안 끝난 대신결제뿐이다. */
function AcctSub() {
  const { rows: adv } = useCollection<Adv>('adv')

  const n: Partial<Record<(typeof acctTabs)[number], number>> = {
    adv: adv.filter((a) => a.state !== 'done').length,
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
  /* 고른 해를 들고 다닌다. 2027 년 총괄을 보다가 왼쪽에서 사용내역을
     누르면 말없이 2026 년이 열려서, 두 화면을 견주는 사람이 다른 해를
     견주게 된다. */
  const [sp] = useSearchParams()
  const year = sp.get('year') ?? ''
  return (
    <Row
      items={reportTabs.map((t) => ({
        to: paths.report(t, { year: /^\d{4}$/.test(year) ? year : undefined }),
        label: reportTabLabel[t],
      }))}
    />
  )
}

function ConfSub() {
  return (
    <Row items={confTabs.map((t) => ({ to: paths.conf(t), label: confTabLabel[t] }))} />
  )
}

function RolesSub() {
  return (
    <Row
      items={roleTabs.map((t) => ({ to: paths.roleTab(t), label: roleTabLabel[t] }))}
    />
  )
}

/** 지금 보고 있는 큰 메뉴의 하위 항목. 하위가 없는 메뉴면 아무것도 안 그린다. */
export function SubNav({ section }: { section: string }) {
  if (section === 'docs') return <DocsSub />
  if (section === 'acct') return <AcctSub />
  if (section === 'report') return <ReportSub />
  if (section === 'conf') return <ConfSub />
  if (section === 'roles') return <RolesSub />
  return null
}
