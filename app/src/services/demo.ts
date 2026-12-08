/* ─── 데모 모드 ───
   VITE_DEMO=1 로 띄우면 로그인도 슈파베이스도 없이 가짜 자료로 돈다.
   화면을 확인하거나 남에게 보여줄 때 쓴다. 실제 자료는 건드리지 않는다.

   옛 erp.html 도 config.js 가 비어 있으면 같은 식으로 데모로 빠졌다. */

import type { Collection } from '../types/db'

export const isDemo = import.meta.env.VITE_DEMO === '1'

export const DEMO_UID = 'demo-ceo'

export const demoMembers = [
  { uid: 'demo-ceo', name: '최대표', email: 'ceo@example.com', role: 'admin' as const },
  { uid: 'demo-acc1', name: '김회계', email: 'acc1@example.com', role: 'acct' as const },
  { uid: 'demo-acc2', name: '정회계', email: 'acc2@example.com', role: 'acct' as const },
  { uid: 'demo-t1', name: '이팀원', email: 't1@example.com', role: 'member' as const },
  { uid: 'demo-t2', name: '박팀원', email: 't2@example.com', role: 'member' as const },
]

/** 각 collection 의 가짜 자료. 모양은 실제와 똑같이 맞춘다 —
 *  모양이 다르면 데모에서만 되고 진짜에서는 깨진다. */
export const demoData: Partial<Record<Collection, Record<string, object>>> = {
  config: {
    roles: {
      map: {
        'demo-acc1': 'accounting',
        'demo-acc2': 'accounting',
        'demo-ceo': 'ceo',
      },
    },
    org: {
      name: '마이티블레싱',
      ceo: '최대표',
      addr: '서울특별시 ○○구 ○○로 00',
      tel1: '02-000-0000',
      email: 'contact@example.com',
    },
  },

  banks: {
    b1: { name: '주거래', no: '000-0000-0000', open: 12_000_000, ord: 1 },
    b2: { name: '운영비', no: '000-1111-1111', open: 2_000_000, ord: 2 },
  },

  people: {
    p1: { name: '이팀원', uid: 'demo-t1' },
    p2: { name: '박팀원', uid: 'demo-t2' },
    p3: { name: '한도우미' },
  },

  events: {
    ev_ever: {
      name: '에버랜드 크리스마스',
      on: '2026-11-28',
      place: '에버랜드',
      status: 'paid',
      paidOn: '2026-12-02',
      payBank: 'b1',
      mode: 'calc',
      rev: 4_000_000,
      opex: 300_000,
      tax: 0,
      ratio: 50,
      rate: 150_000,
      cap: 300_000,
      unit: 10_000,
      rcvs: [{ id: 'r1', on: '2026-11-20', amt: 4_000_000, bank: 'b1' }],
      members: [
        { pid: 'p1', n: '이팀원', r: '진행', days: 1, fix: 300_000 },
        { pid: 'p2', n: '박팀원', r: '음향', days: 1, fix: 200_000 },
        { pid: 'p3', n: '한도우미', r: '보조', days: 1, fix: 100_000 },
      ],
    },
    ev_myeong: {
      name: '명성교회 성탄 공연',
      on: '2026-12-20',
      place: '명성교회',
      status: 'submitted',
      mode: 'calc',
      rev: 6_000_000,
      opex: 500_000,
      tax: 0,
      ratio: 50,
      rate: 150_000,
      cap: 300_000,
      unit: 10_000,
      rcvs: [{ id: 'r1', on: '2026-12-05', amt: 2_000_000, bank: 'b1' }],
      members: [
        { pid: 'p1', n: '이팀원', r: '진행', days: 2, fix: 300_000 },
        { pid: 'p2', n: '박팀원', r: '음향', days: 1, fix: 250_000 },
      ],
    },
  },

  approvals: {
    ev_ever__accounting__demo_acc1: {
      eventId: 'ev_ever',
      uid: 'demo-acc1',
      kind: 'accounting',
      at: '2026-11-29T01:00:00.000Z',
    },
    ev_ever__ceo__demo_ceo: {
      eventId: 'ev_ever',
      uid: 'demo-ceo',
      kind: 'ceo',
      at: '2026-12-01T02:00:00.000Z',
    },
    ev_ever__paid__demo_acc1: {
      eventId: 'ev_ever',
      uid: 'demo-acc1',
      kind: 'paid',
      note: '지급 완료',
      at: '2026-12-02T03:00:00.000Z',
    },
  },

  ledger: {
    l1: {
      on: '2026-11-20',
      dir: 'in',
      amt: 4_000_000,
      bank: 'b1',
      ev: 'ev_ever',
      biz: '다. 예배운영',
      item: '행사 수입',
      memo: '에버랜드 크리스마스 수입',
      src: 'rev:ev_ever:r1',
    },
    l2: {
      on: '2026-12-02',
      dir: 'out',
      amt: 1_050_000,
      bank: 'b1',
      ev: 'ev_ever',
      biz: '다. 예배운영',
      item: '사례비',
      memo: '에버랜드 크리스마스 사례비',
      way: '계좌이체',
      src: 'ev:ev_ever',
    },
    l3: {
      on: '2026-12-03',
      dir: 'out',
      amt: 180_000,
      bank: 'b2',
      biz: '가. 경상운영',
      item: '사무용품',
      memo: '프린터 토너',
      way: '카드',
    },
    l4: {
      on: '2026-12-04',
      dir: 'move',
      amt: 1_000_000,
      bank: 'b1',
      to: 'b2',
      memo: '운영비 이체',
    },
  },

  budgets: {
    bg1: { y: '2026', biz: '가. 경상운영', m: '', amt: 3_000_000, memo: '연간' },
    bg2: { y: '2026', ev: 'ev_ever', amt: 1_000_000, memo: '행사 예산' },
  },

  adv: {
    ad1: {
      on: '2026-12-01',
      amt: 46_000,
      item: '스태프 야식',
      way: '개인카드',
      biz: '다. 예배운영',
      ev: 'ev_ever',
      uid: 'demo-t1',
      state: 'open',
    },
    ad2: {
      on: '2026-11-15',
      amt: 12_000,
      item: '주차비',
      way: '현금',
      biz: '가. 경상운영',
      uid: 'demo-t2',
      state: 'done',
      doneOn: '2026-11-30',
    },
  },

  docs: {
    d1: {
      type: 'expense',
      title: '11월 사무용품 지출결의',
      no: '마블 지출 2024/2026-002호',
      date: '2026-12-03',
      bodyText: '프린터 토너 2개와 복사용지 1박스를 구입했습니다.',
      amount: 180_000,
      drafter: 'demo-t1',
      steps: [
        { uid: 'demo-acc1', role: '검토', state: 'approved', at: '2026-12-03T05:00:00.000Z' },
        { uid: 'demo-ceo', role: '승인', state: 'pending' },
      ],
      updatedAt: '2026-12-03T05:00:00.000Z',
    },
    d2: {
      type: 'official',
      title: '명성교회 공연 협조 요청',
      no: '마블 제2024/2026-014호',
      date: '2026-12-01',
      bodyText: '성탄 공연 관련 장소 사용 협조를 요청드립니다.',
      drafter: 'demo-ceo',
      steps: [{ uid: 'demo-ceo', role: '승인', state: 'approved', at: '2026-12-01T01:00:00.000Z' }],
      updatedAt: '2026-12-01T01:00:00.000Z',
    },
    d3: {
      type: 'purchase',
      title: '무선 마이크 2대 구매품의',
      no: '마블 제2024/2026-015호',
      date: '2026-12-08',
      bodyText: '현장 음향용 무선 마이크 2대가 필요합니다.',
      amount: 860_000,
      status: 'draft',
      drafter: 'demo-ceo',
      steps: [],
      updatedAt: '2026-12-08T09:00:00.000Z',
    },
  },
}
