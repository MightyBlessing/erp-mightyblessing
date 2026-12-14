/* ─── 엑셀 파일 만들기 ───
   .xlsx 는 그냥 zip 이다. 안에 XML 몇 장이 들어 있다. 그 몇 장을
   직접 적는다.

   왜 라이브러리를 안 쓰나: 엑셀을 읽는 라이브러리는 전부 크다 —
   400KB 쯤 늘어난다. 우리가 필요한 건 「표를 그대로 내려주기」
   하나뿐이고, 그건 아래 300 줄로 끝난다. 수식도 그림도 안 쓴다.

   CSV 가 아니라 xlsx 인 까닭: 한글 CSV 는 엑셀에서 열면 글자가
   깨지는 일이 잦고(BOM 을 붙여도 설정에 따라 다르다), 금액이 숫자가
   아니라 글자로 들어가서 합계를 못 낸다. 세무사에게 보내는 파일이
   깨져 있으면 그 자리에서 되묻는 전화가 온다.

   zip 은 압축 없이(store) 넣는다. 표 몇 장이라 크기가 문제되지 않고,
   압축을 넣으면 그만큼 코드가 늘어난다. */

export type Cell = string | number | null | undefined

export interface Sheet {
  name: string
  /** 첫 줄부터 그대로 적는다. 머리글도 여기 포함해서 넣는다. */
  rows: Cell[][]
  /** 굵게 할 윗줄 수. 안 주면 1 줄. 0 이면 머리글 없음. */
  head?: number
  /** 칸 너비(글자 수). 안 주면 엑셀 기본값. */
  widths?: number[]
}

/* ── 글자 다루기 ── */

const enc = new TextEncoder()

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    /* 엑셀이 못 읽는 제어문자. 장부 적요에 가끔 섞여 들어온다. */
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
}

/** 0 → A, 25 → Z, 26 → AA */
export function colName(i: number): string {
  let s = ''
  let n = i
  while (n >= 0) {
    s = String.fromCharCode(65 + (n % 26)) + s
    n = Math.floor(n / 26) - 1
  }
  return s
}

/** 엑셀 탭 이름 규칙: 31 자까지, : \ / ? * [ ] 금지, 비면 안 된다. */
export function sheetName(s: string, i: number): string {
  const t = String(s ?? '')
    .replace(/[:\\/?*[\]]/g, ' ')
    .trim()
    .slice(0, 31)
  return t || '시트' + (i + 1)
}

/** 「2026-01-09」를 엑셀 날짜값으로. 엑셀은 1899-12-30 을 0 으로 센다.
 *  (1900 년 윤년 버그 때문에 12-31 이 아니라 12-30 이다.) */
export function dateSerial(s: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return null
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const base = Date.UTC(1899, 11, 30)
  const d = Math.round((t - base) / 86400000)
  return d > 0 ? d : null
}

/* ── 시트 한 장 ── */

/* 칸 모양 번호. styles.xml 의 cellXfs 차례와 같아야 한다. */
const S_PLAIN = 0
const S_HEAD = 1
const S_MONEY = 2
const S_DATE = 3

function sheetXml(sh: Sheet): string {
  const head = sh.head ?? 1
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
  ]
  if (sh.widths?.length) {
    out.push('<cols>')
    sh.widths.forEach((w, i) => {
      out.push(
        `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`,
      )
    })
    out.push('</cols>')
  }
  /* 머리글이 있으면 거기서 틀을 고정한다. 768 줄짜리 표를 내려보다
     보면 네 번째 칸이 거래처인지 적요인지 금방 잊는다. */
  out.push('<sheetData>')
  sh.rows.forEach((row, r) => {
    const n = r + 1
    out.push(`<row r="${n}">`)
    row.forEach((v, c) => {
      const ref = colName(c) + n
      if (v === null || v === undefined || v === '') {
        /* 빈 칸은 아예 안 적는다. 파일이 작아지고 엑셀도 똑같이 읽는다. */
        return
      }
      if (typeof v === 'number') {
        if (!Number.isFinite(v)) return
        out.push(`<c r="${ref}" s="${S_MONEY}"><v>${v}</v></c>`)
        return
      }
      const d = r >= head ? dateSerial(v) : null
      if (d !== null) {
        out.push(`<c r="${ref}" s="${S_DATE}"><v>${d}</v></c>`)
        return
      }
      const s = r < head ? S_HEAD : S_PLAIN
      out.push(
        `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(
          v,
        )}</t></is></c>`,
      )
    })
    out.push('</row>')
  })
  out.push('</sheetData></worksheet>')
  return out.join('')
}

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="2">' +
  '<numFmt numFmtId="164" formatCode="#,##0"/>' +
  '<numFmt numFmtId="165" formatCode="yyyy&quot;-&quot;mm&quot;-&quot;dd"/>' +
  '</numFmts>' +
  '<fonts count="2">' +
  '<font><sz val="11"/><name val="맑은 고딕"/></font>' +
  '<font><b/><sz val="11"/><name val="맑은 고딕"/></font>' +
  '</fonts>' +
  '<fills count="2">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '</fills>' +
  '<borders count="1"><border/></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="4">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>'

/** 파일 한 벌을 만든다. 이름 → 내용. zip 에 이 차례로 들어간다. */
export function xlsxParts(sheets: Sheet[]): { name: string; body: string }[] {
  const list = sheets.length ? sheets : [{ name: '시트1', rows: [] }]
  const names = list.map((s, i) => sheetName(s.name, i))

  const types =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    list
      .map(
        (_s, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join('') +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '</Types>'

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>'

  const book =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    names
      .map(
        (n, i) =>
          `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
      )
      .join('') +
    '</sheets></workbook>'

  const bookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    list
      .map(
        (_s, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
      )
      .join('') +
    `<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>'

  return [
    { name: '[Content_Types].xml', body: types },
    { name: '_rels/.rels', body: rootRels },
    { name: 'xl/workbook.xml', body: book },
    { name: 'xl/_rels/workbook.xml.rels', body: bookRels },
    { name: 'xl/styles.xml', body: STYLES },
    ...list.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      body: sheetXml(s),
    })),
  ]
}

/* ── zip ── */

let TABLE: Uint32Array | null = null
function crcTable(): Uint32Array {
  if (TABLE) return TABLE
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c >>> 0
  }
  TABLE = t
  return t
}

export function crc32(buf: Uint8Array): number {
  const t = crcTable()
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** 압축 없이 담은 zip. 엑셀도 압축 안 한 zip 을 그대로 읽는다. */
export function zip(files: { name: string; body: string }[]): Uint8Array {
  const parts = files.map((f) => {
    const name = enc.encode(f.name)
    const data = enc.encode(f.body)
    return { name, data, crc: crc32(data) }
  })

  let size = 0
  for (const p of parts) size += 30 + p.name.length + p.data.length
  for (const p of parts) size += 46 + p.name.length
  size += 22

  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  let at = 0
  const offs: number[] = []

  const u16 = (v: number) => {
    view.setUint16(at, v, true)
    at += 2
  }
  const u32 = (v: number) => {
    view.setUint32(at, v >>> 0, true)
    at += 4
  }
  const put = (b: Uint8Array) => {
    out.set(b, at)
    at += b.length
  }

  for (const p of parts) {
    offs.push(at)
    u32(0x04034b50)
    u16(20) // 풀려면 필요한 판
    u16(0x0800) // 파일 이름이 UTF-8 이라는 표시
    u16(0) // 압축 안 함
    u16(0) // 시각 — 늘 같은 값으로 둔다
    u16(0x21) // 1980-01-01
    u32(p.crc)
    u32(p.data.length)
    u32(p.data.length)
    u16(p.name.length)
    u16(0)
    put(p.name)
    put(p.data)
  }

  const cd = at
  parts.forEach((p, i) => {
    u32(0x02014b50)
    u16(20) // 만든 판
    u16(20)
    u16(0x0800)
    u16(0)
    u16(0)
    u16(0x21)
    u32(p.crc)
    u32(p.data.length)
    u32(p.data.length)
    u16(p.name.length)
    u16(0) // extra
    u16(0) // comment
    u16(0) // disk
    u16(0) // 속성
    u32(0)
    u32(offs[i])
    put(p.name)
  })

  /* 꼬리표를 적기 전에 재 둔다. u32 를 부르면 at 이 움직여서,
     꼬리표 안에서 at - cd 를 쓰면 12 바이트가 더 세어진다. */
  const cdSize = at - cd

  u32(0x06054b50)
  u16(0)
  u16(0)
  u16(parts.length)
  u16(parts.length)
  u32(cdSize)
  u32(cd)
  u16(0)

  return out
}

export function xlsxBytes(sheets: Sheet[]): Uint8Array {
  return zip(xlsxParts(sheets))
}

/** 파일로 내려준다. 이름 끝에 .xlsx 가 없으면 붙인다. */
export function saveXlsx(filename: string, sheets: Sheet[]): void {
  const name = /\.xlsx$/i.test(filename) ? filename : filename + '.xlsx'
  const bytes = xlsxBytes(sheets)
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  /* 바로 거두면 사파리에서 내려받기가 끊긴다. 한 숨 뒤에 치운다. */
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
