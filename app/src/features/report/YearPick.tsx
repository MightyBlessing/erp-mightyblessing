/* 보고서 네 화면이 같은 모양으로 해를 고르게 한다. 화면마다 따로
   적으면 한 곳만 고치는 날이 오고, 그러면 총괄은 2027 년인데
   사용내역은 2026 년인 채로 두 숫자를 견주게 된다. */

import { useSearchParams } from 'react-router-dom'
import { ledgerYears, defaultYear } from './total'
import type { LedRowFull } from '../acct/ledger'

/** 주소의 ?year= 를 읽고 쓴다. 고른 해는 그대로 복사해 보낼 수 있다. */
export function useYear(ledger: readonly LedRowFull[]): {
  year: string
  years: string[]
  setYear: (v: string) => void
} {
  const [sp, setSp] = useSearchParams()
  const years = ledgerYears(ledger)
  const got = sp.get('year') ?? ''
  /* 장부에 없는 해를 주소로 받으면 그대로 둔다 — 「2025 년은 비었다」가
     사실이고, 말없이 올해로 바꾸면 주소를 보낸 사람이 딴 걸 본다. */
  const year = /^\d{4}$/.test(got) ? got : defaultYear(ledger)

  return {
    year,
    years,
    setYear(v: string) {
      const next = new URLSearchParams(sp)
      next.set('year', v)
      setSp(next, { replace: true })
    },
  }
}

export function YearPick({
  year,
  years,
  setYear,
}: {
  year: string
  years: string[]
  setYear: (v: string) => void
}) {
  /* 고른 해가 목록에 없으면 앞에 끼워 넣는다. 안 그러면 고른 값이
     안 보이는 select 가 되어, 첫 항목을 고른 것처럼 보인다. */
  const list = years.includes(year) ? years : [year, ...years]
  return (
    <select
      value={year}
      onChange={(e) => setYear(e.target.value)}
      aria-label="해"
      style={{ minWidth: 100 }}
    >
      {list.map((y) => (
        <option key={y} value={y}>
          {y}년
        </option>
      ))}
    </select>
  )
}
