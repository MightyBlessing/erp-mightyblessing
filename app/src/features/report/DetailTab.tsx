/* ─── 사용내역 ───
   회계 시트의 「가. 운영비」~「라. 사업비」 탭 자리다. 사업을 하나
   고르면 그 사업의 한 해가 통으로 뜨고, 세부항목으로 한 번 더 좁힐 수
   있다. 숫자를 세는 법은 총괄과 같다 — features/report/detail.ts.

   표를 둘로 나눈 까닭: 시트 탭도 위쪽에 항목별 소계가 있고 아래에
   거래가 쭉 있다. 소계만 보고 넘어가는 날이 대부분이고, 「이 항목이
   뭐였지」가 생길 때만 아래를 본다. */

import { Link, useSearchParams } from 'react-router-dom'
import { useCollection } from '../../hooks/useCollection'
import { useLists } from '../conf/lists'
import { won } from '../format'
import { paths } from '../../routes/paths'
import { rowMonth, ofYear } from './total'
import { useYear, YearPick } from './YearPick'
import { saveXlsx } from './xlsx'
import { detailSheets, fileName } from './exports'
import {
  detailOf,
  bizNames,
  monthsOf,
  itemOf,
  NO_ITEM,
  type ItemBrief,
} from './detail'
import type { LedRowFull } from '../acct/ledger'
import type { Bank } from '../../types/db'

/** 사업을 안 고른 상태. 사업 이름에 쓰일 일이 없는 글자를 쓴다. */
const ALL = '*'

const TH = { whiteSpace: 'nowrap' } as const

function money(n: number, dir?: 'in' | 'out') {
  if (!n) return <span style={{ color: 'var(--faint)' }}>·</span>
  return (
    <span style={{ color: dir === 'in' ? 'var(--info)' : undefined }}>
      {dir === 'in' ? '+' : dir === 'out' ? '−' : ''}
      {won(n)}
    </span>
  )
}

export function DetailTab() {
  const { rows: all } = useCollection<LedRowFull>('ledger')
  const { rows: banks } = useCollection<Bank>('banks')
  const lists = useLists()

  /* 고른 조건은 주소에 둔다. 「다. 예배운영 8월」을 그대로 복사해서
     보낼 수 있어야 회계 담당과 같은 화면을 보고 이야기한다. */
  const [sp, setSp] = useSearchParams()
  const { year, years, setYear } = useYear(all)
  /* 해를 먼저 거르고 센다. 총괄도 같은 해만 세므로 두 화면이 맞는다. */
  const ledger = ofYear(all, year)
  const names = bizNames(ledger, lists.biz)
  /* 아무것도 안 고르면 첫 사업으로 연다. 시트도 탭 하나가 열린 채로
     뜨지, 네 탭을 한꺼번에 보여주지 않는다. */
  const biz = sp.get('biz') ?? names[0] ?? ALL
  const item = sp.get('item') ?? ''
  const month = Number(sp.get('month') ?? '') || 0
  const q = sp.get('q') ?? ''

  function setParam(k: string, v: string) {
    const next = new URLSearchParams(sp)
    if (v) next.set(k, v)
    else next.delete(k)
    /* 사업을 바꾸면 세부항목은 치운다. 안 치우면 다른 사업에 없는
       항목이 걸린 채로 열려서 「거래가 없습니다」만 뜬다. */
    if (k === 'biz') next.delete('item')
    setSp(next, { replace: true })
  }

  const bankName = (id?: string) => banks.find((b) => b.id === id)?.name ?? '—'

  const d = detailOf(ledger, {
    biz: biz === ALL ? undefined : biz,
    item: item || undefined,
    month: month || undefined,
    q: q || undefined,
  })
  const months = monthsOf(
    biz === ALL ? ledger : ledger.filter((r) => (r.biz ?? '').trim() === biz),
  )

  function download() {
    saveXlsx(
      fileName(
        '마이티블레싱',
        '사용내역',
        biz === ALL ? '전체' : biz,
        year,
        month ? month + '월' : '',
        item,
      ),
      detailSheets({
        title: biz === ALL ? '사업 전체' : biz,
        rows: d.rows,
        items: d.items,
        bankName,
      }),
    )
  }

  if (!all.length) {
    return (
      <section className="card">
        <div className="empty">
          <strong>아직 볼 게 없습니다</strong>
          장부에 거래가 쌓이면 사업마다 한 해 내역이 통으로 뜹니다.
        </div>
      </section>
    )
  }

  return (
    <div className="stack">
      <section className="card">
        <div className="filterbar">
          <YearPick year={year} years={years} setYear={setYear} />
          {names.map((b) => (
            <button
              key={b}
              className={'btn sm' + (biz === b ? ' primary' : '')}
              onClick={() => setParam('biz', b)}
            >
              {b}
            </button>
          ))}
          <button
            className={'btn sm' + (biz === ALL ? ' primary' : '')}
            onClick={() => setParam('biz', ALL)}
          >
            사업 전체
          </button>
        </div>

        <div className="filterbar" style={{ marginTop: 10 }}>
          <select
            value={month ? String(month) : ''}
            onChange={(e) => setParam('month', e.target.value)}
          >
            <option value="">한 해 전부</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {m}월
              </option>
            ))}
          </select>
          <input
            value={q}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder="거래처 · 사용내역에서 찾기"
          />
          {item ? (
            <button className="btn sm" onClick={() => setParam('item', '')}>
              「{item}」 치우기 ✕
            </button>
          ) : null}
          <span style={{ flex: 1 }} />
          {/* 지금 화면에 뜬 그대로 내려간다. 달이나 세부항목을 골라
              두었으면 그것만 담긴다 — 화면과 파일이 다르면 어느 쪽이
              맞는지 확인하러 다시 열어 봐야 한다. */}
          <button className="btn sm" onClick={download} disabled={!d.n}>
            엑셀로 내려받기
          </button>
        </div>

        <div style={{ marginTop: 10, fontSize: 13, color: 'var(--muted)' }}>
          {biz === ALL ? '사업 전체' : biz}
          {month ? ` · ${month}월` : ''}
          {item ? ` · ${item}` : ''} · {d.n}건 · 입금 {won(d.inSum)} · 출금{' '}
          {won(d.outSum)} · 수지{' '}
          <b style={{ color: d.net < 0 ? 'var(--bad)' : 'var(--ink)' }}>
            {won(d.net)}
          </b>
        </div>
      </section>

      <section className="card">
        <h2>
          세부항목
          <span className="gradefee" style={{ marginLeft: 8 }}>
            눌러서 그 항목만 보기
          </span>
        </h2>
        {!d.items.length ? (
          <div className="empty">
            <strong>해당하는 거래가 없습니다</strong>
          </div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th style={TH}>항목</th>
                  <th className="num">건수</th>
                  <th className="num">입금</th>
                  <th className="num">출금</th>
                  <th className="num">수지</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((it) => (
                  <ItemRow
                    key={it.item}
                    it={it}
                    on={item === it.item}
                    pick={() => setParam('item', item === it.item ? '' : it.item)}
                  />
                ))}
                <tr>
                  <th style={TH}>합계</th>
                  <th className="num">
                    {d.items.reduce((a, x) => a + x.n, 0)}
                  </th>
                  <th className="num">
                    {won(d.items.reduce((a, x) => a + x.inSum, 0))}
                  </th>
                  <th className="num">
                    {won(d.items.reduce((a, x) => a + x.outSum, 0))}
                  </th>
                  <th className="num">
                    {won(d.items.reduce((a, x) => a + x.net, 0))}
                  </th>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>
          거래
          <span className="gradefee" style={{ marginLeft: 8 }}>
            회계 시트의 사업 탭과 같은 차례입니다 (날짜순)
          </span>
        </h2>
        {!d.rows.length ? (
          <div className="empty">
            <strong>거래가 없습니다</strong>
            {q ? '찾는 말에 걸리는 줄이 없습니다.' : ''}
          </div>
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th style={TH}>날짜</th>
                  <th style={TH}>세부항목</th>
                  <th style={TH}>거래처</th>
                  <th>사용내역</th>
                  <th style={TH}>결제방법</th>
                  <th style={TH}>통장</th>
                  <th className="num">금액</th>
                </tr>
              </thead>
              <tbody>
                {d.rows.map((r) => (
                  <Row key={r.id} r={r} bank={bankName(r.bank)} />
                ))}
                <tr>
                  <th colSpan={6} style={TH}>
                    합계 {d.n}건 · 입금 {won(d.inSum)} · 출금 {won(d.outSum)}
                  </th>
                  <th
                    className="num"
                    style={{ color: d.net < 0 ? 'var(--bad)' : undefined }}
                  >
                    {won(d.net)}
                  </th>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        <p className="hint" style={{ marginTop: 10 }}>
          달은 거래한 날이 아니라 그 돈이 속한 달(귀속 월)로 묶습니다 — 총괄과
          같은 기준이라 두 화면의 숫자가 맞습니다. 통장 이동은 수입도 지출도
          아니라서 빼고 셌습니다. 줄을 고치려면{' '}
          <Link to={paths.acct('book', { biz: biz === ALL ? undefined : biz })}>
            회계 → 장부
          </Link>
          에서 하세요.
        </p>
      </section>
    </div>
  )
}

function ItemRow({
  it,
  on,
  pick,
}: {
  it: ItemBrief
  on: boolean
  pick: () => void
}) {
  return (
    <tr style={on ? { background: 'var(--soft, rgba(127,127,127,.12))' } : undefined}>
      <td style={TH}>
        <button
          type="button"
          onClick={pick}
          style={{
            border: 0,
            background: 'transparent',
            font: 'inherit',
            color: 'inherit',
            cursor: 'pointer',
            padding: 0,
            fontWeight: on ? 600 : undefined,
            whiteSpace: 'nowrap',
          }}
          aria-pressed={on}
        >
          {it.item}
        </button>
      </td>
      <td className="num">{it.n}</td>
      <td className="num">{money(it.inSum, 'in')}</td>
      <td className="num">{money(it.outSum, 'out')}</td>
      <td
        className="num"
        style={{ fontWeight: 600, color: it.net < 0 ? 'var(--bad)' : undefined }}
      >
        {won(it.net)}
      </td>
    </tr>
  )
}

function Row({ r, bank }: { r: LedRowFull; bank: string }) {
  /* 귀속 월이 날짜의 달과 다를 때만 알린다. 늘 적으면 칸 하나가
     더 늘어나는데, 대부분의 줄은 둘이 같아서 읽을 것이 없다. */
  const m = rowMonth(r)
  const same = m === Number(String(r.on ?? '').slice(5, 7))
  const it = itemOf(r)
  return (
    <tr>
      <td style={TH}>
        {r.on}
        {same ? null : (
          <span style={{ color: 'var(--warn)', fontSize: 11.5, marginLeft: 6 }}>
            {m}월 몫
          </span>
        )}
      </td>
      <td style={{ ...TH, color: it === NO_ITEM ? 'var(--faint)' : undefined }}>
        {it}
      </td>
      <td style={TH}>{r.party || '—'}</td>
      <td>{r.memo || '—'}</td>
      <td style={{ ...TH, color: 'var(--muted)' }}>{r.way || '—'}</td>
      <td style={{ ...TH, color: 'var(--muted)' }}>{bank}</td>
      <td className="num" style={TH}>
        {money(Number(r.amt) || 0, r.dir === 'in' ? 'in' : 'out')}
      </td>
    </tr>
  )
}
