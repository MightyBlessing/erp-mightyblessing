/* 자료는 전부 지어낸 것이다. 저장소가 공개라 실제 장부를 넣지 않는다.
   모양만 시트와 같게 두면 번역이 맞는지는 똑같이 확인된다. */

import { describe, it, expect } from 'vitest'
import { parseSheet, ymd, money, impId, clashFrom, sameMoney } from './import'
import type { Bank, LedgerRow } from '../../types/db'

const BANKS: Bank[] = [
  { id: 'b1', name: '가통장' },
  { id: 'b2', name: '나통장' },
  { id: 'b3', name: '다통장' },
]

const HEAD =
  '순번\t월별\t날짜\t사업명\t세부항목\t거래처\t사용내역\t입/출금\t금액(원)\t계좌\t결제방법\t대신결제\t비고'

const sheet = (...rows: string[]) => [HEAD, ...rows].join('\n')
const run = (text: string, existing: string[] = []) =>
  parseSheet(text, BANKS, new Set(existing))

/** 시트 한 줄. 안 준 칸은 비워 둔다. */
function line(o: {
  seq: string
  on: string
  dir: string
  amt: string
  bank: string
  biz?: string
  item?: string
  party?: string
  memo?: string
  way?: string
  adv?: string
  note?: string
}) {
  return [
    o.seq,
    '1',
    o.on,
    o.biz ?? '가. 운영비',
    o.item ?? '기타회비',
    o.party ?? '아무개',
    o.memo ?? '',
    o.dir,
    o.amt,
    o.bank,
    o.way ?? '',
    o.adv ?? '',
    o.note ?? '',
  ].join('\t')
}

describe('날짜 읽기', () => {
  it('시트에서 복사하면 「2026년 01월 01일」로 온다', () => {
    expect(ymd('2026년 01월 01일')).toBe('2026-01-01')
  })
  it('점으로 찍은 것도 읽는다', () => {
    expect(ymd('2026. 1. 1')).toBe('2026-01-01')
    expect(ymd('2026-01-26')).toBe('2026-01-26')
    expect(ymd('2026/1/26')).toBe('2026-01-26')
  })
  it('xlsx 를 거쳐 오면 날수로 온다', () => {
    /* 46023 = 2026-01-01. 엑셀은 1899-12-30 부터 센다. */
    expect(ymd('46023')).toBe('2026-01-01')
    expect(ymd('46023.0')).toBe('2026-01-01')
  })
  it('못 읽는 건 빈 문자열이다 — 그래야 그 줄만 막힌다', () => {
    expect(ymd('')).toBe('')
    expect(ymd('1월 중')).toBe('')
    expect(ymd('12')).toBe('')
  })
})

describe('금액 읽기', () => {
  it('쉼표와 원 표시를 떼고 읽는다', () => {
    expect(money('1,234,567')).toBe(1234567)
    expect(money('20,000원')).toBe(20000)
    expect(money('-30000')).toBe(-30000)
  })
  it('숫자가 아니면 null 이다', () => {
    expect(money('')).toBeNull()
    expect(money('미정')).toBeNull()
  })
})

describe('방향 — 마이너스는 뒤집는다', () => {
  it('「출금 −○○」은 돌려받은 돈이니 입금이다', () => {
    const r = run(
      sheet(line({ seq: '8', on: '2026년 02월 27일', dir: '출금', amt: '-30,000', bank: '가통장' })),
    )
    expect(r.rows[0].row).toMatchObject({ dir: 'in', amt: 30000, bank: 'b1' })
  })

  it('보통 출금은 그대로 출금이다', () => {
    const r = run(
      sheet(line({ seq: '21', on: '2026년 01월 16일', dir: '출금', amt: '600,000', bank: '나통장' })),
    )
    expect(r.rows[0].row).toMatchObject({ dir: 'out', amt: 600000, bank: 'b2' })
  })

  it('금액은 언제나 0보다 크게 들어간다', () => {
    const r = run(
      sheet(line({ seq: '23', on: '2026년 01월 22일', dir: '입금', amt: '-50,000', bank: '나통장' })),
    )
    expect(r.rows[0].row).toMatchObject({ dir: 'out', amt: 50000 })
    expect(r.rows[0].row!.amt).toBeGreaterThan(0)
  })
})

describe('이월금액 — 장부가 아니라 통장으로', () => {
  it('건너뛰고 어디에 넣으라고 말해 준다', () => {
    const r = run(
      sheet(
        line({
          seq: '1',
          on: '2026년 01월 01일',
          dir: '입금',
          amt: '1,000,000',
          bank: '가통장',
          memo: '2025년 이월 금액',
          note: '이월금액',
        }),
      ),
    )
    expect(r.skip).toBe(1)
    expect(r.add).toBe(0)
    expect(r.rows[0].why).toContain('통장')
  })
})

describe('통장 이동 — 두 줄을 한 줄로', () => {
  const MOVE = sheet(
    line({ seq: '4', on: '2026년 01월 26일', dir: '입금', amt: '-1,000,000', bank: '가통장', memo: '통장이동1' }),
    line({ seq: '25', on: '2026년 01월 26일', dir: '입금', amt: '1,000,000', bank: '나통장', memo: '통장이동1' }),
  )

  it('한 줄이 된다', () => {
    const r = run(MOVE)
    expect(r.rows).toHaveLength(1)
    expect(r.add).toBe(1)
  })

  it('보낸 통장에서 받은 통장으로 간다', () => {
    const r = run(MOVE).rows[0].row!
    expect(r).toMatchObject({ dir: 'move', amt: 1000000, bank: 'b1', to: 'b2' })
  })

  it('어느 두 줄이 합쳐졌는지 보여준다', () => {
    expect(run(MOVE).rows[0].seq).toBe('4+25')
  })

  it('짝이 없으면 그 줄만 막고 이유를 말한다', () => {
    const half = sheet(
      line({ seq: '4', on: '2026년 01월 26일', dir: '입금', amt: '-1,000,000', bank: '가통장', memo: '통장이동1' }),
    )
    const r = run(half)
    expect(r.err).toBe(1)
    expect(r.rows[0].why).toContain('짝이 없습니다')
  })

  it('금액이 안 맞으면 넣지 않는다 — 조용히 한쪽만 넣는 게 제일 나쁘다', () => {
    const bad = sheet(
      line({ seq: '4', on: '2026년 01월 26일', dir: '입금', amt: '-1,000,000', bank: '가통장', memo: '통장이동1' }),
      line({ seq: '25', on: '2026년 01월 26일', dir: '입금', amt: '900,000', bank: '나통장', memo: '통장이동1' }),
    )
    const r = run(bad)
    expect(r.err).toBe(2)
    expect(r.add).toBe(0)
  })

  it('같은 통장끼리면 막는다', () => {
    const same = sheet(
      line({ seq: '4', on: '2026년 01월 26일', dir: '입금', amt: '-1,000,000', bank: '가통장', memo: '통장이동1' }),
      line({ seq: '25', on: '2026년 01월 26일', dir: '입금', amt: '1,000,000', bank: '가통장', memo: '통장이동1' }),
    )
    expect(run(same).err).toBe(2)
  })

  it('이동이 둘이어도 이름으로 갈라서 묶는다', () => {
    const two = sheet(
      line({ seq: '4', on: '2026년 01월 26일', dir: '입금', amt: '-1,000,000', bank: '가통장', memo: '통장이동1' }),
      line({ seq: '25', on: '2026년 01월 26일', dir: '입금', amt: '1,000,000', bank: '나통장', memo: '통장이동1' }),
      line({ seq: '7', on: '2026년 02월 17일', dir: '입금', amt: '-600,000', bank: '가통장', memo: '통장이동2' }),
      line({ seq: '30', on: '2026년 02월 17일', dir: '입금', amt: '600,000', bank: '나통장', memo: '통장이동2' }),
    )
    const r = run(two)
    expect(r.add).toBe(2)
    expect(r.rows.map((x) => x.seq)).toEqual(['4+25', '7+30'])
  })
})

describe('못 넣는 줄은 그 줄만 막는다', () => {
  it('통장 이름이 장부에 없으면 막는다', () => {
    const r = run(
      sheet(line({ seq: '9', on: '2026년 01월 05일', dir: '출금', amt: '10,000', bank: '라통장' })),
    )
    expect(r.err).toBe(1)
    expect(r.rows[0].why).toContain('라통장')
  })

  it('한 줄이 막혀도 나머지는 들어간다', () => {
    const r = run(
      sheet(
        line({ seq: '9', on: '2026년 01월 05일', dir: '출금', amt: '10,000', bank: '라통장' }),
        line({ seq: '10', on: '2026년 01월 06일', dir: '출금', amt: '20,000', bank: '가통장' }),
      ),
    )
    expect(r.err).toBe(1)
    expect(r.add).toBe(1)
  })

  it('순번이 없으면 막는다 — 두 번 넣는 걸 막을 수가 없다', () => {
    const r = run(
      sheet(line({ seq: '', on: '2026년 01월 05일', dir: '출금', amt: '10,000', bank: '가통장' })),
    )
    expect(r.err).toBe(1)
    expect(r.rows[0].why).toContain('순번')
  })

  it('날짜를 못 읽으면 막는다', () => {
    const r = run(sheet(line({ seq: '9', on: '1월 중', dir: '출금', amt: '10,000', bank: '가통장' })))
    expect(r.err).toBe(1)
    expect(r.rows[0].why).toContain('날짜')
  })

  it('입금도 출금도 아니면 막는다', () => {
    const r = run(sheet(line({ seq: '9', on: '2026년 01월 05일', dir: '이체', amt: '10,000', bank: '가통장' })))
    expect(r.err).toBe(1)
    expect(r.rows[0].why).toContain('입/출금')
  })

  it('0원은 건너뛴다', () => {
    const r = run(sheet(line({ seq: '9', on: '2026년 01월 05일', dir: '출금', amt: '0', bank: '가통장' })))
    expect(r.skip).toBe(1)
  })
})

describe('두 번 붙여넣어도 두 번 안 들어간다', () => {
  const ONE = sheet(
    line({ seq: '21', on: '2026년 01월 16일', dir: '출금', amt: '600,000', bank: '나통장' }),
  )

  it('같은 순번은 같은 id 다', () => {
    expect(run(ONE).rows[0].row!.id).toBe(impId('21'))
  })

  it('이미 있으면 덮어쓰기로 센다', () => {
    const r = run(ONE, [impId('21')])
    expect(r.over).toBe(1)
    expect(r.add).toBe(0)
  })

  it('어디서 온 줄인지 남긴다', () => {
    expect(run(ONE).rows[0].row!.src).toBe('sheet:21')
  })
})

describe('붙여넣는 모양', () => {
  const ROW = line({
    seq: '21',
    on: '2026년 01월 16일',
    dir: '출금',
    amt: '600,000',
    bank: '나통장',
    biz: '나. 컨테이너',
    item: '월세',
    party: '집주인',
    memo: '1월 월세',
    way: '계좌이체',
    note: '메모',
  })

  it('머리글이 없어도 차례대로 읽는다', () => {
    const r = parseSheet(ROW, BANKS, new Set())
    expect(r.add).toBe(1)
    expect(r.rows[0].row).toMatchObject({ amt: 600000, bank: 'b2' })
  })

  it('칸 차례가 바뀌어도 머리글이 있으면 따라간다', () => {
    const flipped = [
      '날짜\t금액(원)\t입/출금\t계좌\t순번\t사업명',
      '2026년 01월 16일\t600,000\t출금\t나통장\t21\t나. 컨테이너',
    ].join('\n')
    const r = parseSheet(flipped, BANKS, new Set())
    expect(r.rows[0].row).toMatchObject({
      on: '2026-01-16',
      amt: 600000,
      dir: 'out',
      bank: 'b2',
      biz: '나. 컨테이너',
    })
  })

  it('시트의 칸을 장부의 칸으로 옮긴다', () => {
    const r = parseSheet(sheet(ROW), BANKS, new Set()).rows[0].row!
    expect(r).toMatchObject({
      biz: '나. 컨테이너',
      item: '월세',
      party: '집주인',
      memo: '1월 월세',
      way: '계좌이체',
      note: '메모',
    })
  })

  it('빈 줄은 없는 셈 친다', () => {
    const r = parseSheet(sheet(ROW, '', '\t\t\t'), BANKS, new Set())
    expect(r.rows).toHaveLength(1)
  })

  it('대신결제가 적혀 있으면 따로 말해 준다', () => {
    const adv = line({
      seq: '21',
      on: '2026년 01월 16일',
      dir: '출금',
      amt: '600,000',
      bank: '나통장',
      adv: '아무개',
    })
    expect(parseSheet(sheet(adv), BANKS, new Set()).warn[0]).toContain('대신결제')
  })

  it('아무것도 안 붙여넣으면 아무 일도 안 일어난다', () => {
    const r = parseSheet('', BANKS, new Set())
    expect(r.rows).toHaveLength(0)
    expect(r.add).toBe(0)
  })
})

/* ─── 한 달치를 통째로 ───
   실제로 옮길 때의 모양이다. 이월 두 줄과 이동 두 줄이 섞여 있다. */
describe('한 달치 — 이월 2 + 이동 2 + 보통 6', () => {
  const MONTH = sheet(
    line({ seq: '1', on: '2026년 01월 01일', dir: '입금', amt: '1,000,000', bank: '가통장', memo: '2025년 이월 금액', note: '이월금액' }),
    line({ seq: '2', on: '2026년 01월 01일', dir: '입금', amt: '5,000,000', bank: '나통장', memo: '2025년 이월 금액', note: '이월금액' }),
    line({ seq: '3', on: '2026년 01월 24일', dir: '입금', amt: '100', bank: '가통장', memo: '이자' }),
    line({ seq: '4', on: '2026년 01월 26일', dir: '입금', amt: '-300,000', bank: '가통장', memo: '통장이동1' }),
    line({ seq: '5', on: '2026년 01월 26일', dir: '입금', amt: '300,000', bank: '나통장', memo: '통장이동1' }),
    line({ seq: '6', on: '2026년 01월 08일', dir: '출금', amt: '8,500', bank: '나통장', biz: '나. 컨테이너', item: '마컨자재구입비' }),
    line({ seq: '7', on: '2026년 01월 16일', dir: '출금', amt: '600,000', bank: '나통장', biz: '나. 컨테이너', item: '월세' }),
    line({ seq: '8', on: '2026년 01월 12일', dir: '출금', amt: '33,000', bank: '나통장', item: '통신비' }),
    line({ seq: '9', on: '2026년 01월 22일', dir: '입금', amt: '-500,000', bank: '나통장', item: '기타회비' }),
    line({ seq: '10', on: '2026년 02월 02일', dir: '출금', amt: '20,000', bank: '가통장', biz: '나. 컨테이너', item: '월세' }),
  )
  const r = run(MONTH)

  it('10줄이 장부 7줄 + 통장 2줄이 된다', () => {
    expect(r.add).toBe(7)
    expect(r.skip).toBe(2)
    expect(r.err).toBe(0)
  })

  it('이월을 통장 시작 잔액으로 두면 잔액이 맞는다', () => {
    const bal: Record<string, number> = { b1: 1_000_000, b2: 5_000_000, b3: 0 }
    for (const x of r.rows) {
      const g = x.row
      if (!g) continue
      if (g.dir === 'move') {
        bal[g.bank] -= g.amt
        bal[g.to!] += g.amt
      } else bal[g.bank] += g.dir === 'in' ? g.amt : -g.amt
    }
    /* 가통장: 100만 + 100 − 30만(보냄) − 2만 = 680,100 */
    expect(bal.b1).toBe(680_100)
    /* 나통장: 500만 + 30만(받음) − 8,500 − 60만 − 33,000 − 50만 = 4,158,500 */
    expect(bal.b2).toBe(4_158_500)
  })

  it('이동은 수입에도 지출에도 안 들어간다', () => {
    const sum = (dir: string) =>
      r.rows.filter((x) => x.row?.dir === dir).reduce((a, x) => a + x.row!.amt, 0)
    expect(sum('in')).toBe(100)
    expect(sum('out')).toBe(8_500 + 600_000 + 33_000 + 500_000 + 20_000)
    expect(r.rows.filter((x) => x.row?.dir === 'move')).toHaveLength(1)
  })

  it('다시 붙여넣으면 전부 덮어쓰기가 된다', () => {
    const ids = r.rows.filter((x) => x.row).map((x) => x.row!.id)
    const again = run(MONTH, ids)
    expect(again.over).toBe(7)
    expect(again.add).toBe(0)
  })
})

/* ── 검산 : 이미 장부에 있는 줄과 겹치는가 ──
   지급완료로 ERP 가 만든 줄 위에 통장 시트를 그대로 붙이면 같은 돈이
   두 줄이 된다. 순번이 없는 줄이라 덮어쓰기도 안 걸린다. */
describe('겹치는 줄 찾기', () => {
  const led = (o: Partial<LedgerRow>): LedgerRow =>
    ({
      id: 'x1',
      on: '2026-05-10',
      dir: 'out',
      amt: 300000,
      bank: 'b1',
      src: 'ev:e1',
      memo: '사례비',
      ...o,
    }) as LedgerRow

  const imp = (text: string, ledger: LedgerRow[]) =>
    parseSheet(text, BANKS, new Set(), ledger)

  const row = line({ seq: '1', on: '2026-05-10', dir: '출금', amt: '300,000', bank: '가통장' })

  it('같은 통장·금액·방향이고 날짜가 가까우면 겹친다고 본다', () => {
    const r = imp(sheet(row), [led({})])
    expect(r.dup).toBe(1)
    expect(r.rows[0].clash?.src).toBe('ev:e1')
    expect(r.rows[0].clash?.gap).toBe(0)
  })

  it('사흘까지는 겹친 것으로 본다', () => {
    expect(imp(sheet(row), [led({ on: '2026-05-13' })]).dup).toBe(1)
    expect(imp(sheet(row), [led({ on: '2026-05-14' })]).dup).toBe(0)
  })

  it('방향이나 통장이 다르면 다른 돈이다', () => {
    expect(imp(sheet(row), [led({ dir: 'in' })]).dup).toBe(0)
    expect(imp(sheet(row), [led({ bank: 'b2' })]).dup).toBe(0)
    expect(imp(sheet(row), [led({ amt: 300001 })]).dup).toBe(0)
  })

  it('시트에서 들어온 줄끼리는 순번이 가리니 보지 않는다', () => {
    expect(imp(sheet(row), [led({ src: 'sheet:9' })]).dup).toBe(0)
  })

  it('덮어쓸 줄은 같은 줄이 다시 온 것이라 겹침이 아니다', () => {
    const r = parseSheet(sheet(row), BANKS, new Set([impId('1')]), [led({})])
    expect(r.over).toBe(1)
    expect(r.dup).toBe(0)
  })

  it('장부를 안 주면 아무것도 안 걸린다 — 옛 호출부가 그대로 돈다', () => {
    expect(run(sheet(row)).dup).toBe(0)
  })

  it('날짜가 가장 가까운 줄을 짚는다', () => {
    const r = imp(sheet(row), [led({ id: 'far', on: '2026-05-12' }), led({ id: 'near' })])
    expect(r.rows[0].clash?.id).toBe('near')
  })
})

describe('겹친 줄의 출처', () => {
  it('사람 말로 적는다', () => {
    expect(clashFrom('ev:e1')).toBe('행사 지급')
    expect(clashFrom('rev:e1:r1')).toBe('행사 수입')
    expect(clashFrom('evitem:e1')).toBe('행사 세부내역')
    expect(clashFrom('doc:d1')).toBe('지출결의서')
    expect(clashFrom('')).toBe('손으로 넣은 줄')
  })
})

/* 반대 방향 겹침 — 시트를 먼저 가져온 뒤 행사에서 「장부에 넣기」를
   누르는 경우. 자료는 전부 지어낸 것이다. */
describe('sameMoney — 장부에 같은 돈이 이미 있나', () => {
  const L = (o: Record<string, unknown>) =>
    ({ id: 'l1', on: '2026-11-25', dir: 'out', amt: 1_000_000, bank: 'b1', ...o }) as never

  const want = { on: '2026-11-25', dir: 'out', amt: 1_000_000 }

  it('같은 날 같은 금액이면 잡는다', () => {
    expect(sameMoney([L({})], want)).toHaveLength(1)
  })

  it('통장이 달라도 잡는다 — 시트가 어느 통장으로 적었는지는 다를 수 있다', () => {
    expect(sameMoney([L({ bank: 'b9' })], want)).toHaveLength(1)
  })

  it('사흘 안이면 잡고 나흘 넘으면 안 잡는다', () => {
    expect(sameMoney([L({ on: '2026-11-28' })], want)).toHaveLength(1)
    expect(sameMoney([L({ on: '2026-11-30' })], want)).toHaveLength(0)
  })

  it('금액이 다르면 안 잡는다', () => {
    expect(sameMoney([L({ amt: 1_000_001 })], want)).toHaveLength(0)
  })

  it('입출금 방향이 다르면 안 잡는다', () => {
    expect(sameMoney([L({ dir: 'in' })], want)).toHaveLength(0)
  })

  it('제 줄은 건너뛴다 — 자기 자신을 겹쳤다고 하면 안 된다', () => {
    const rows = [L({ src: 'ev:e1' })]
    expect(sameMoney(rows, want, 'ev:e1')).toHaveLength(0)
    expect(sameMoney(rows, want, 'ev:e2')).toHaveLength(1)
  })

  it('가까운 날부터 보여준다', () => {
    const got = sameMoney([L({ id: 'far', on: '2026-11-28' }), L({ id: 'near' })], want)
    expect(got.map((d) => d.id)).toEqual(['near', 'far'])
  })

  it('지급일이 비어 있으면 금액만으로 찾고 그렇게 표시한다', () => {
    /* 지난 정산 중에 지급일이 안 적힌 것이 있다. 날짜를 못 맞춰 보면
       아예 안 보여주는 것보다 금액만으로라도 띄우는 게 낫다. */
    const got = sameMoney([L({ on: '2026-01-01' })], { ...want, on: '' })
    expect(got).toHaveLength(1)
    expect(got[0].gap).toBe(-1)
  })

  it('금액이 0이면 아무것도 안 잡는다 — 0원끼리 다 걸린다', () => {
    expect(sameMoney([L({ amt: 0 })], { ...want, amt: 0 })).toHaveLength(0)
  })
})
