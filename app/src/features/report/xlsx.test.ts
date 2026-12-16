import { describe, it, expect } from 'vitest'
import {
  colName,
  sheetName,
  dateSerial,
  crc32,
  zip,
  xlsxParts,
  xlsxBytes,
} from './xlsx'

const enc = new TextEncoder()
const dec = new TextDecoder()

describe('칸 이름', () => {
  it('A 부터 센다', () => {
    expect(colName(0)).toBe('A')
    expect(colName(25)).toBe('Z')
    expect(colName(26)).toBe('AA')
    expect(colName(27)).toBe('AB')
    expect(colName(51)).toBe('AZ')
    expect(colName(52)).toBe('BA')
  })
})

describe('탭 이름', () => {
  it('엑셀이 못 쓰는 글자를 치운다', () => {
    expect(sheetName('가/나:다*라', 0)).toBe('가 나 다 라')
  })

  it('31 자에서 자른다', () => {
    expect(sheetName('가'.repeat(40), 0).length).toBe(31)
  })

  it('비면 번호를 붙인다', () => {
    expect(sheetName('', 2)).toBe('시트3')
    expect(sheetName('   ', 0)).toBe('시트1')
  })
})

describe('날짜값', () => {
  /* 엑셀의 기준점은 1899-12-30 이다. 1900 년을 윤년으로 잘못 세는
     버그가 있어서 12-31 로 잡으면 하루씩 밀린다. */
  it('엑셀과 같은 수를 낸다', () => {
    expect(dateSerial('1900-01-01')).toBe(2)
    expect(dateSerial('2026-01-09')).toBe(46031)
  })

  it('날짜가 아니면 null 이다', () => {
    expect(dateSerial('2026-1-9')).toBe(null)
    expect(dateSerial('어진')).toBe(null)
    expect(dateSerial('')).toBe(null)
  })
})

describe('crc32', () => {
  it('널리 쓰이는 확인값과 같다', () => {
    /* '123456789' 의 CRC-32 는 0xCBF43926 이다. 어느 zip 구현이든 같다. */
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926)
  })

  it('빈 내용은 0 이다', () => {
    expect(crc32(new Uint8Array(0))).toBe(0)
  })
})

describe('zip', () => {
  const z = zip([
    { name: 'a.txt', body: '가나다' },
    { name: 'b/c.txt', body: 'hello' },
  ])

  it('PK 로 시작한다', () => {
    expect([...z.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
  })

  it('끝에 중앙목록 꼬리표가 있다', () => {
    const tail = z.slice(z.length - 22, z.length - 18)
    expect([...tail]).toEqual([0x50, 0x4b, 0x05, 0x06])
  })

  it('파일 수가 맞다', () => {
    const v = new DataView(z.buffer, z.byteOffset, z.byteLength)
    expect(v.getUint16(z.length - 12, true)).toBe(2)
  })

  it('이름과 내용이 그대로 들어 있다', () => {
    const s = dec.decode(z)
    expect(s).toContain('a.txt')
    expect(s).toContain('가나다')
    expect(s).toContain('b/c.txt')
  })

  it('중앙목록의 자리와 크기가 실제와 맞다', () => {
    const v = new DataView(z.buffer, z.byteOffset, z.byteLength)
    /* 꼬리표 22 바이트 중 크기는 +12, 자리는 +16 에 적혀 있다. */
    const size = v.getUint32(z.length - 22 + 12, true)
    const off = v.getUint32(z.length - 22 + 16, true)
    expect(off + size).toBe(z.length - 22)
    expect(v.getUint32(off, true)).toBe(0x02014b50)
  })
})

describe('엑셀 파일 속', () => {
  const parts = xlsxParts([
    {
      name: '사용내역',
      rows: [
        ['날짜', '거래처', '금액'],
        ['2026-01-09', '어진 & 벗', -240000],
      ],
      widths: [12, 20, 14],
    },
    { name: '요약', rows: [['항목'], ['월세']] },
  ])
  const by = (n: string) => parts.find((p) => p.name === n)?.body ?? ''

  it('엑셀이 찾는 파일이 다 있다', () => {
    const names = parts.map((p) => p.name)
    expect(names).toContain('[Content_Types].xml')
    expect(names).toContain('_rels/.rels')
    expect(names).toContain('xl/workbook.xml')
    expect(names).toContain('xl/_rels/workbook.xml.rels')
    expect(names).toContain('xl/styles.xml')
    expect(names).toContain('xl/worksheets/sheet1.xml')
    expect(names).toContain('xl/worksheets/sheet2.xml')
  })

  it('탭 이름이 통째로 들어간다', () => {
    expect(by('xl/workbook.xml')).toContain('name="사용내역"')
    expect(by('xl/workbook.xml')).toContain('name="요약"')
  })

  it('시트마다 이어주는 줄이 있고, 모양표도 이어져 있다', () => {
    const rels = by('xl/_rels/workbook.xml.rels')
    expect(rels).toContain('worksheets/sheet1.xml')
    expect(rels).toContain('worksheets/sheet2.xml')
    expect(rels).toContain('Target="styles.xml"')
    /* 모양표의 번호가 시트 번호와 겹치면 엑셀이 파일을 못 연다. */
    expect(rels).toContain('Id="rId3" ')
  })

  it('금액은 글자가 아니라 숫자로 들어간다', () => {
    const s = by('xl/worksheets/sheet1.xml')
    expect(s).toContain('<v>-240000</v>')
    expect(s).not.toContain('>-240000<\/t>')
  })

  it('날짜는 엑셀 날짜값으로 들어간다', () => {
    expect(by('xl/worksheets/sheet1.xml')).toContain('<v>46031</v>')
  })

  it('머리글은 날짜로 바꾸지 않고 굵게만 한다', () => {
    const s = by('xl/worksheets/sheet1.xml')
    expect(s).toContain('s="1" t="inlineStr"><is><t xml:space="preserve">날짜')
  })

  it('&, < 같은 글자를 안전하게 적는다', () => {
    expect(by('xl/worksheets/sheet1.xml')).toContain('어진 &amp; 벗')
  })

  it('칸 너비를 적는다', () => {
    expect(by('xl/worksheets/sheet1.xml')).toContain('width="12"')
  })
})

describe('시트가 없어도 파일은 만들어진다', () => {
  it('빈 시트 한 장이 들어간다', () => {
    const b = xlsxBytes([])
    expect(b.length).toBeGreaterThan(400)
    expect([...b.slice(0, 2)]).toEqual([0x50, 0x4b])
  })
})
