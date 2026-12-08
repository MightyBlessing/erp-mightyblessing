/* ─── 고를 수 있는 이름들 ───
   계정과목 · 사업 구분 · 지급 수단. 셋 다 config/lists 문서 한 장에
   들어 있고, 비어 있으면 아래 기본값을 쓴다. 옛 erp.html 과 같은
   계약이라 어느 쪽에서 고쳐도 같이 보인다.

   기본값은 erp.html 에서 글자 그대로 옮겼다. 여기 이름이 다르면
   옛 앱에서 적은 장부 줄의 「세훈카드」가 새 앱의 고르는 칸에 없어서,
   그 줄을 열었다가 저장하는 것만으로 분류가 조용히 바뀐다. */

import { useDoc } from '../../hooks/useCollection'

export const ACCOUNTS_DEF = [
  '사례비',
  '인건비',
  '임차료',
  '장비·대여',
  '재료비',
  '인쇄·홍보',
  '교통비',
  '식비',
  '수수료',
  '기타',
]

export const BIZ_DEF = ['가. 운영비', '나. 컨테이너', '다. 예배운영', '라. 사업비']

export const PAYWAY_DEF = [
  '계좌이체',
  '세훈카드',
  '준철카드',
  '준철카드(신용)',
  '현금영수증',
  '세금계산서',
  '현금',
]

export type ListKey = 'accounts' | 'biz' | 'payway'

export interface ListDef {
  k: ListKey
  t: string
  d: string[]
  h: string
}

export const LISTS: ListDef[] = [
  {
    k: 'accounts',
    t: '계정과목',
    d: ACCOUNTS_DEF,
    h: '지출결의서에서 고르는 항목입니다.',
  },
  {
    k: 'biz',
    t: '사업 구분',
    d: BIZ_DEF,
    h: '장부와 행사별 수지를 가르는 기준입니다. 회계 시트의 사업명과 같게 두세요.',
  },
  { k: 'payway', t: '지급 수단', d: PAYWAY_DEF, h: '장부에 적는 결제 방법입니다.' },
]

export type ListsDoc = Partial<Record<ListKey, string[]>>

/** 고쳐 둔 게 있으면 그걸, 없으면 기본값. 빈 배열은 「안 고쳤다」로 본다 —
 *  실수로 다 지웠을 때 고를 게 하나도 없는 칸이 생기면 안 된다. */
export function cfgList(lists: ListsDoc | undefined, k: ListKey): string[] {
  const v = lists?.[k]
  return v && v.length ? v : (LISTS.find((l) => l.k === k)!.d as string[])
}

/** 한 줄에 하나씩 적은 글을 목록으로. 빈 줄과 앞뒤 공백은 버리고,
 *  같은 이름이 두 번 들어가지 않게 한다. */
export function parseList(text: string): string[] {
  const out: string[] = []
  for (const line of text.split('\n')) {
    const v = line.trim()
    if (v && !out.includes(v)) out.push(v)
  }
  return out
}

export interface Lists {
  accounts: string[]
  biz: string[]
  payway: string[]
  /** 고쳐 둔 원본. 저장할 때 나머지 목록을 지우지 않으려면 이게 필요하다. */
  raw: ListsDoc
}

export function useLists(): Lists {
  const doc = useDoc<ListsDoc>('config', 'lists')
  return {
    accounts: cfgList(doc, 'accounts'),
    biz: cfgList(doc, 'biz'),
    payway: cfgList(doc, 'payway'),
    raw: doc ?? {},
  }
}
