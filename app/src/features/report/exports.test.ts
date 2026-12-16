/* 자료는 전부 지어낸 것이다. 저장소가 공개라 실제 장부를 넣지 않는다. */

import { describe, it, expect } from 'vitest'
import { ledgerSheet, detailSheets, totalSheets, taxSheets, fileName } from './exports'
import { totalOf } from './total'
import { taxBook } from './tax'
import { detailOf } from './detail'
import type { LedRowFull } from '../acct/ledger'

const BIZ = ['가. 운영비', '다. 예배운영']
const bankName = (id?: string) => (id === 'b1' ? '주거래' : '운영비')

let n = 0
function row(p: Partial<LedRowFull>): LedRowFull {
  return {
    id: 'r' + ++n,
    on: '2026-03-02',
    dir: 'out',
    amt: 0,
    bank: 'b1',
    ...p,
  } as LedRowFull
}

const rows = [
  row({ on: '2026-03-02', dir: 'out', amt: 500000, biz: '가. 운영비', item: '월세', party: '한빛', memo: '3월 월세', way: '계좌이체' }),
  row({ on: '2026-03-09', dir: 'in', amt: 120000, biz: '가. 운영비', item: '월세', bank: 'b2' }),
  row({ on: '2026-03-11', dir: 'in', amt: 1000000, biz: '다. 예배운영', item: '260523_가나_매출' }),
  row({ on: '2026-03-12', dir: 'move', amt: 2000000, to: 'b2' }),
]

describe('거래 시트', () => {
  const s = ledgerSheet('거래', rows.slice(0, 3), bankName)

  it('칸 이름이 회계 시트와 같다', () => {
    expect(s.rows[0]).toEqual([
      '날짜', '귀속월', '사업', '세부항목', '거래처', '사용내역',
      '결제방법', '통장', '입금', '출금',
    ])
  })

  it('입금과 출금을 다른 칸에 적는다', () => {
    const out = s.rows[1]
    expect(out[8]).toBe('')
    expect(out[9]).toBe(500000)
    const inn = s.rows[2]
    expect(inn[8]).toBe(120000)
    expect(inn[9]).toBe('')
  })

  it('통장은 이름으로 적는다 — id 를 받은 사람은 못 읽는다', () => {
    expect(s.rows[1][7]).toBe('주거래')
    expect(s.rows[2][7]).toBe('운영비')
  })

  it('맨 밑에 합계 줄이 있다', () => {
    const last = s.rows[s.rows.length - 1]
    expect(last[0]).toBe('합계')
    expect(last[5]).toBe('3건')
    expect(last[8]).toBe(1120000)
    expect(last[9]).toBe(500000)
  })

  it('날짜는 글자 그대로 둔다 — 엑셀 쪽에서 날짜로 바꾼다', () => {
    expect(s.rows[1][0]).toBe('2026-03-02')
  })
})

describe('사용내역 내려받기', () => {
  const d = detailOf(rows, { biz: '가. 운영비' })
  const sheets = detailSheets({
    title: '가. 운영비',
    rows: d.rows,
    items: d.items,
    bankName,
  })

  it('시트가 둘이다 — 세부항목과 거래', () => {
    expect(sheets.map((s) => s.name)).toEqual(['세부항목', '거래'])
  })

  it('세부항목 합계가 화면 숫자와 같다', () => {
    const last = sheets[0].rows[sheets[0].rows.length - 1]
    expect(last[0]).toBe('합계')
    expect(last[2]).toBe(d.inSum)
    expect(last[3]).toBe(d.outSum)
  })

  it('통장 이동은 안 들어간다', () => {
    expect(sheets[1].rows.length).toBe(1 + d.rows.length + 1)
  })
})

describe('총괄 내려받기', () => {
  const t = totalOf(rows, BIZ)
  const sheets = totalSheets(t, 3)

  it('시트가 둘이다', () => {
    expect(sheets.map((s) => s.name)).toEqual(['총괄', '세부항목'])
  })

  it('고른 달까지만 칸을 만든다', () => {
    expect(sheets[0].rows[0]).toEqual(['사업', '구분', '합계', '1월', '2월', '3월'])
  })

  it('사업마다 입금·출금·합계 세 줄이다', () => {
    const r = sheets[0].rows
    expect(r[1][0]).toBe('가. 운영비')
    expect(r[1][1]).toBe('입금')
    expect(r[2][1]).toBe('출금')
    expect(r[3][1]).toBe('합계')
    /* 3 월 칸(머리글 셋 뒤의 세 번째) */
    expect(r[2][5]).toBe(500000)
  })

  it('맨 밑에 월 누계가 있다', () => {
    const r = sheets[0].rows
    expect(r[r.length - 1][0]).toBe('월 누계')
  })

  it('세부항목 시트에 행사 묶음과 항목이 다 있다', () => {
    const flat = sheets[1].rows.map((x) => x.join('|')).join('\n')
    expect(flat).toContain('260523_가나')
    expect(flat).toContain('매출')
  })
})

describe('세무 자료 내려받기', () => {
  const book = taxBook(rows, 'h1')
  const sheets = taxSheets({
    year: '2026',
    term: 'h1',
    book,
    bankName,
    wh: [
      {
        ym: '2026-03',
        people: [
          {
            key: 'p:p1', pid: 'p1', name: '한사람', n: 2, amount: 300000,
            evList: ['어떤 행사'], incCalc: 9000, locCalc: 900,
            inc: 9000, loc: 900, fixed: false, note: '',
          },
        ],
      },
    ],
  })

  it('시트가 넷이다', () => {
    expect(sheets.map((s) => s.name)).toEqual(['요약', '매출', '매입', '사례비'])
  })

  it('요약에 매출·매입과 증빙 가르기가 있다', () => {
    const flat = sheets[0].rows.map((r) => r.join('|')).join('\n')
    expect(flat).toContain('매출 (들어온 돈)|1120000')
    expect(flat).toContain('매입 (나간 돈)|500000')
    expect(flat).toContain('증빙이 없는 매입|500000')
  })

  it('부가세액을 셈하지 않았다고 적어 둔다', () => {
    const flat = sheets[0].rows.map((r) => r.join('|')).join('\n')
    expect(flat).toContain('부가세액은 셈하지 않았습니다')
  })

  it('사례비 시트에 주민등록번호 칸은 있고 값은 비어 있다', () => {
    expect(sheets[3].rows[0][6]).toBe('주민등록번호')
    expect(sheets[3].rows[1][6]).toBe('')
  })

  it('사례비 합계가 맞다', () => {
    const last = sheets[3].rows[sheets[3].rows.length - 1]
    expect(last[0]).toBe('합계')
    expect(last[3]).toBe(300000)
    expect(last[4]).toBe(9000)
  })
})

describe('파일 이름', () => {
  it('공백과 못 쓰는 글자를 걷는다', () => {
    expect(fileName('마이티블레싱', '사용내역', '가. 운영비', 2026)).toBe(
      '마이티블레싱_사용내역_가.운영비_2026',
    )
  })

  it('빈 조각은 건너뛴다', () => {
    expect(fileName('가', '', '나')).toBe('가_나')
  })
})
