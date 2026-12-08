/* ─── 접어 두는 카드 ───
   「계산 과정이나 설정처럼 복잡한 내용은 필요할 때 따로 열어볼 수
   있게」 — 양수빈, 2026-12-04 시안.

   한 행사에 한 번 정하고 다시 안 보는 값들이 정산표보다 위에 앉아
   있었다. 접어 두되 접힌 줄에 지금 기준값(sum)을 적는다 — 열지
   않고도 확인은 된다. 그게 없으면 접는 순간 값이 사라진 것과 같다.

   편 상태를 주소에 두지 않는 이유: 이건 화면을 보는 사람의 손버릇이지
   그 화면이 무엇인가가 아니다. 남에게 보낼 주소에 들어갈 것이 아니다. */

import { useState, type ReactNode } from 'react'

export function FoldCard({
  title,
  sum,
  badge,
  open = false,
  children,
}: {
  title: string
  /** 접혀 있을 때 오른쪽에 적는 지금 값 */
  sum?: ReactNode
  badge?: ReactNode
  open?: boolean
  children: ReactNode
}) {
  const [on, setOn] = useState(open)
  return (
    <section className="card">
      <h2
        style={{
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: on ? 14 : 0,
        }}
        onClick={() => setOn((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setOn((v) => !v)
          }
        }}
        role="button"
        tabIndex={0}
        aria-expanded={on}
      >
        <span
          style={{
            display: 'inline-block',
            width: 12,
            transition: 'transform .12s',
            transform: `rotate(${on ? 90 : 0}deg)`,
            color: 'var(--muted)',
          }}
        >
          ▸
        </span>
        <span style={{ whiteSpace: 'nowrap' }}>{title}</span>
        {badge ? (
          <span style={{ fontWeight: 400, fontSize: 12.5, color: 'var(--muted)' }}>
            {badge}
          </span>
        ) : null}
        <span style={{ flex: 1 }} />
        {!on && sum ? (
          <span style={{ fontWeight: 400, fontSize: 12.5, color: 'var(--muted)' }}>
            {sum}
          </span>
        ) : null}
      </h2>
      {on ? children : null}
    </section>
  )
}
