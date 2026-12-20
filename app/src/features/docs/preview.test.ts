import { describe, expect, it } from 'vitest'
import {
  docPreview,
  expensePreview,
  applyPreview,
  previewHTML,
  docFileName,
  expTotal,
  type PreviewCtx,
} from './preview'
import type { Doc } from './doc'

const ctx: PreviewCtx = {
  logo: null,
  seal: 'data:image/png;base64,SEAL',
  nameOf: (u) => ({ u1: '김회계', u2: '최대표' })[u] ?? '알 수 없음',
  eventName: () => '에버랜드 크리스마스',
}

function doc(over: Partial<Doc> = {}): Doc {
  return {
    id: 'd1',
    type: 'official',
    no: '마블 제2024/2026-014호',
    date: '2026-12-01',
    to: '명성교회',
    subject: '공연 협조 요청',
    signer: '마이티블레싱대표',
    paras: ['첫째 문단입니다.', '둘째 문단입니다.'],
    steps: [
      { uid: 'u1', state: 'approved', at: '2026-12-01T05:00:00.000Z' },
      { uid: 'u2', state: 'approved', at: '2026-12-01T06:00:00.000Z' },
    ],
    ...over,
  }
}

describe('직인', () => {
  /* 승인 전에 직인이 찍히면 결재가 안 끝난 문서가 완성된 공문처럼
     밖으로 나간다. 이건 되돌릴 수가 없다. */
  it('승인이 끝나야 찍힌다', () => {
    const html = docPreview(doc(), ctx)
    expect(html).toContain('class="sealimg"')
    expect(html).not.toContain('직인<br>위치')
  })

  it('결재가 도는 중에는 자리만 보인다', () => {
    const d = doc({
      steps: [
        { uid: 'u1', state: 'approved', at: '2026-12-01T05:00:00.000Z' },
        { uid: 'u2', state: 'pending' },
      ],
    })
    const html = docPreview(d, ctx)
    expect(html).toContain('직인<br>위치')
    expect(html).not.toContain('class="sealimg"')
  })

  it('반려된 문서에는 안 찍힌다', () => {
    const d = doc({ steps: [{ uid: 'u1', state: 'rejected', at: '2026-12-01T05:00:00.000Z' }] })
    expect(docPreview(d, ctx)).not.toContain('class="sealimg"')
  })

  it('직인이 등록돼 있지 않으면 「미등록」이라고 적는다', () => {
    const html = docPreview(doc(), { ...ctx, seal: null })
    expect(html).toContain('직인<br>미등록')
  })

  it('문서가 직인을 빼라고 하면 자리까지 없앤다', () => {
    const html = docPreview(doc({ seal: false }), ctx)
    expect(html).not.toContain('class="seal"')
    expect(html).not.toContain('class="sealimg"')
  })
})

describe('공문 본문', () => {
  it('넣은 값은 태그로 읽히지 않는다', () => {
    /* 결재가 도는 중에도 고칠 수 있으므로, 누가 본문에 태그를 적어
       넣을 수 있다. 그대로 찍으면 공문이 깨지거나 남의 코드가 끼어든다. */
    const html = docPreview(doc({ to: '<script>bad()</script>' }), ctx)
    expect(html).not.toContain('<script>bad()')
    expect(html).toContain('&lt;script&gt;')
  })

  it('줄바꿈은 살려서 그린다', () => {
    const html = docPreview(doc({ paras: ['첫 줄\n둘째 줄'] }), ctx)
    expect(html).toContain('첫 줄<br>둘째 줄')
  })

  it('붙임이 없으면 「끝.」만 오른쪽에 온다', () => {
    expect(docPreview(doc(), ctx)).toContain('<div class="end">끝.</div>')
  })

  it('붙임이 하나면 번호를 안 붙인다', () => {
    const html = docPreview(doc({ att: [{ t: '공연 계획서 1부' }] }), ctx)
    expect(html).toContain('공연 계획서 1부　　끝.')
    expect(html).not.toContain('1. 공연 계획서')
  })

  it('붙임이 여럿이면 번호를 붙이고 마지막에 「끝.」', () => {
    const html = docPreview(doc({ att: [{ t: '계획서' }, { t: '예산서' }] }), ctx)
    expect(html).toContain('1. 계획서')
    expect(html).toContain('2. 예산서　　끝.')
  })

  it('대내용에는 주소·전화·메일을 안 적는다', () => {
    const html = docPreview(doc({ scope: 'in', tel1: '02-000-0000' }), ctx)
    expect(html).not.toContain('02-000-0000')
    expect(html).toContain('<b>시행</b>')
  })
})

describe('지출결의서', () => {
  const exp = doc({
    type: 'expense',
    items: [
      { name: '토너', qty: 2, price: 60_000 },
      { name: '복사용지', qty: 1, price: 60_000 },
    ],
    method: 'card',
    eventId: 'ev_ever',
  })

  it('합계는 수량 × 단가를 다 더한 값이다', () => {
    expect(expTotal(exp)).toBe(180_000)
    expect(expensePreview(exp, ctx)).toContain('180,000원')
  })

  it('지급수단은 한글로 적는다', () => {
    expect(expensePreview(exp, ctx)).toContain('법인카드')
  })

  it('내역이 비면 빈 줄 대신 「내역 없음」', () => {
    expect(expensePreview(doc({ type: 'expense', items: [] }), ctx)).toContain('내역 없음')
  })

  /* 돈을 돌려받을 사람이 누군지가 종이에서 빠져 있었다. 결재를 돌고
     지급까지 끝난 뒤에 장부를 거슬러 보면, 이 돈을 누가 썼는지 종이만
     보고는 알 수 없었다. */
  it('기안자 이름이 종이에 찍힌다', () => {
    const html = expensePreview(doc({ type: 'expense', drafter: 'u1' }), ctx)
    expect(html).toContain('기　안　자')
    expect(html).toContain('김회계')
  })

  it('기안자를 모르면 빈칸이 아니라 — 로 둔다', () => {
    const html = expensePreview(doc({ type: 'expense', drafter: '' }), ctx)
    expect(html).toContain('기　안　자')
    expect(html).toContain('<b>기　안　자</b>—')
  })
})

describe('신청서', () => {
  it('금액 칸은 원 단위로 적는다', () => {
    const html = applyPreview(doc({ type: 'purchase', amount: 860_000 }), ctx)
    expect(html).toContain('860,000원')
  })

  it('비어 있는 칸은 — 로 둔다', () => {
    const html = applyPreview(doc({ type: 'purchase' }), ctx)
    expect(html).toContain('—')
  })

  it('반차는 0.5일로 센다', () => {
    const html = applyPreview(
      doc({ type: 'leave', kind: '반차(오전)', from: '2026-12-10', to: '2026-12-10' }),
      ctx,
    )
    expect(html).toContain('0.5일')
  })
})

describe('previewHTML 가 서식을 고른다', () => {
  it('지출결의서', () => {
    expect(previewHTML(doc({ type: 'expense' }), ctx)).toContain('지 출 결 의 서')
  })
  it('신청서', () => {
    expect(previewHTML(doc({ type: 'trip' }), ctx)).toContain('출장신청서')
  })
  it('그 밖은 공문', () => {
    expect(previewHTML(doc(), ctx)).toContain('<b>수 신</b>')
  })
})

describe('파일 이름', () => {
  it('문서번호와 제목을 붙인다', () => {
    expect(docFileName(doc())).toBe('마블 제2024/2026-014호 공연 협조 요청'.replace('/', '-'))
  })

  it('파일 이름에 못 쓰는 글자는 바꾼다', () => {
    /* 문서번호에 / 가 들어 있다. 그대로 쓰면 폴더로 읽혀서 저장이 안 된다. */
    const nm = docFileName(doc())
    expect(nm).not.toMatch(/[\\/:*?"<>|]/)
  })
})

/* 월급은 지출결의서를 타고 가지만 종이는 달라야 한다. 서류철에서
   한 달치 월급과 밥값이 같은 이름으로 쌓이면 나중에 못 가른다. */
describe('급여 종이', () => {
  const pr = () =>
    doc({
      type: 'expense',
      form: 'payroll',
      ym: '2026-12',
      account: '인건비',
      payee: '이팀원',
      items: [{ name: '2026년 12월 급여', qty: 1, price: 1000, note: '' }],
    })

  it('종이 이름이 급여 지급서다', () => {
    const h = expensePreview(pr(), ctx)
    expect(h).toContain('급 여 지 급 서')
    expect(h).not.toContain('지 출 결 의 서')
  })
  it('행사 칸 대신 귀속월이 찍힌다', () => {
    const h = expensePreview(pr(), ctx)
    expect(h).toContain('귀　속　월')
    expect(h).toContain('2026년 12월')
    expect(h).not.toContain('행　　사')
  })
  it('보통 지출결의서는 그대로 지출결의서다', () => {
    const h = expensePreview(doc({ type: 'expense', payee: '김가게' }), ctx)
    expect(h).toContain('지 출 결 의 서')
    expect(h).toContain('행　　사')
  })
})
