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
    /* 작성중이면서 예산을 넘긴 정산. 「모두 같은 비율로 줄었습니다」
       안내와 올리기 직전 확인이 여기서 돌아간다. 둘 다 예산을 넘겨야만
       나오는 길이라, 넘긴 정산이 데모에 하나는 있어야 한다. */
    ev_draft: {
      name: '은구 콘서트',
      on: '2026-12-03',
      place: '은혜와구원교회',
      status: 'draft',
      mode: 'calc',
      rev: 3_000_000,
      opex: 500_000,
      tax: 0,
      ratio: 50,
      rate: 150_000,
      cap: 300_000,
      unit: 10_000,
      members: [
        { pid: 'p1', n: '이팀원', r: '총괄', days: 1, fix: 500_000 },
        { pid: 'p2', n: '박팀원', r: '무대', days: 1, fix: 400_000 },
        { pid: 'p3', n: '한도우미', r: '진행', days: 1, fix: 300_000 },
      ],
    },
  },

  approvals: {
    /* 회계 2명이 다 봤고 팀원 확인은 아직 하나도 없는 상태.
       「팀원 확인 없이 최종결재」가 여기서만 나온다 — 결재 순서를
       건너뛰는 길이라 데모에 한 건은 서 있어야 눈으로 본다. */
    ev_myeong__accounting__demo_acc1: {
      eventId: 'ev_myeong',
      uid: 'demo-acc1',
      kind: 'accounting',
      at: '2026-12-08T01:00:00.000Z',
    },
    ev_myeong__accounting__demo_acc2: {
      eventId: 'ev_myeong',
      uid: 'demo-acc2',
      kind: 'accounting',
      at: '2026-12-08T04:00:00.000Z',
    },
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

  /* 종을 눌렀을 때 빈 칸만 보이면 알림이 되는지 알 수가 없다.
     둘 중 하나는 안 읽은 것으로 둔다. */
  notifs: {
    n1: {
      to: ['demo-ceo'],
      text: '결재 차례입니다 — 「11월 사무용품 지출결의」',
      doc: 'd1',
      by: 'demo-acc1',
      at: '2026-12-08T05:00:00.000Z',
    },
    n2: {
      to: '*',
      text: '이팀원 님이 「12월 공연 무대 대여」를 기안했습니다',
      doc: 'd4',
      by: 'demo-t1',
      at: '2026-11-28T01:00:00.000Z',
    },
  },

  profiles: {
    'demo-ceo': { notifReadAt: '2026-12-01T00:00:00.000Z' },
  },

  docs: {
    d1: {
      type: 'expense',
      title: '11월 사무용품 지출결의',
      no: '마블 지출 2024/2026-002호',
      date: '2026-12-03',
      bodyText: '프린터 토너 2개와 복사용지 1박스를 구입했습니다.',
      amount: 180_000,
      account: '기타',
      method: 'card',
      payee: '○○문구',
      items: [
        { name: '프린터 토너', qty: 2, price: 60_000, note: '흑백' },
        { name: '복사용지 A4', qty: 1, price: 60_000, note: '1박스' },
      ],
      note: '사무실 상시 비품입니다.',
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
      /* 공문은 bodyText 한 덩어리가 아니라 수신·제목·문단으로 나뉜다.
         미리보기가 실제로 어떻게 생겼는지 보려면 이 칸들이 차 있어야 한다. */
      to: '명성교회 교육위원회',
      cc: '마이티블레싱 운영팀',
      subject: '성탄 공연 장소 사용 협조 요청',
      signer: '마이티블레싱대표',
      scope: 'out',
      addr: '서울특별시 ○○구 ○○로 00',
      tel1: '02-000-0000',
      email: 'contact@example.com',
      paras: [
        '귀 교회의 무궁한 발전을 기원합니다.',
        '본 단체는 2026년 12월 20일 귀 교회에서 성탄 공연을 진행하고자 합니다.',
        '이에 아래와 같이 장소 사용 협조를 요청드리오니 검토하여 주시기 바랍니다.',
      ],
      ov: [
        { k: '행사명', v: '명성교회 성탄 공연' },
        { k: '일시', v: '2026년 12월 20일(일) 14:00 ~ 16:00' },
        { k: '세부장소', v: '본당 및 부속 연습실' },
        { k: '참석인원', v: '약 200명' },
      ],
      att: [{ t: '공연 진행 계획서 1부' }, { t: '무대 배치도 1부' }],
      bodyText: '성탄 공연 관련 장소 사용 협조를 요청드립니다.',
      drafter: 'demo-ceo',
      steps: [
        { uid: 'demo-t1', role: '기안', state: 'approved', at: '2026-11-30T05:00:00.000Z' },
        { uid: 'demo-acc1', role: 'coop', state: 'approved', at: '2026-11-30T08:00:00.000Z' },
        { uid: 'demo-ceo', role: '승인', state: 'approved', at: '2026-12-01T01:00:00.000Z' },
      ],
      updatedAt: '2026-12-01T01:00:00.000Z',
    },
    d3: {
      type: 'purchase',
      title: '무선 마이크 2대 구매품의',
      no: '마블 제2024/2026-015호',
      date: '2026-12-08',
      bodyText: '현장 음향용 무선 마이크 2대가 필요합니다.',
      item: '무선 마이크 2대',
      vendor: '○○음향',
      amount: 860_000,
      when: '2026-12-15',
      acct: '장비·대여',
      why: '현장 마이크 한 대가 고장 나 공연 중 소리가 끊깁니다.',
      status: 'draft',
      drafter: 'demo-ceo',
      steps: [],
      updatedAt: '2026-12-08T09:00:00.000Z',
    },
    /* 지급 화면을 보려면 「승인은 끝났는데 아직 안 나간 돈」과
       「나간 돈」이 둘 다 있어야 한다. */
    d4: {
      type: 'expense',
      title: '12월 공연 무대 대여',
      no: '마블 지출 2024/2026-003호',
      date: '2026-11-28',
      dueDate: '2026-12-05',
      account: '장비·대여',
      method: 'bank',
      payee: '○○무대',
      eventId: 'ev_ever',
      items: [{ name: '무대 설치', qty: 1, price: 1_200_000, note: '' }],
      pay: { schedOn: '2026-12-05' },
      drafter: 'demo-t1',
      steps: [
        { uid: 'demo-t1', role: '기안', state: 'approved', at: '2026-11-28T01:00:00.000Z' },
        { uid: 'demo-acc1', role: 'coop', state: 'approved', at: '2026-11-28T05:00:00.000Z' },
        { uid: 'demo-ceo', role: '승인', state: 'approved', at: '2026-11-29T01:00:00.000Z' },
      ],
      updatedAt: '2026-11-29T01:00:00.000Z',
    },
    d5: {
      type: 'expense',
      title: '11월 인쇄물 제작',
      no: '마블 지출 2024/2026-001호',
      date: '2026-11-10',
      account: '인쇄·홍보',
      method: 'bank',
      payee: '○○인쇄',
      items: [{ name: '포스터 200장', qty: 1, price: 340_000, note: '' }],
      pay: {
        state: 'paid',
        on: '2026-11-15',
        at: '2026-11-15T06:00:00.000Z',
        by: 'demo-acc1',
        memo: '국민은행 이체',
        amount: 340_000,
      },
      drafter: 'demo-t1',
      steps: [
        { uid: 'demo-t1', role: '기안', state: 'approved', at: '2026-11-10T01:00:00.000Z' },
        { uid: 'demo-acc1', role: 'coop', state: 'approved', at: '2026-11-11T01:00:00.000Z' },
        { uid: 'demo-ceo', role: '승인', state: 'approved', at: '2026-11-12T01:00:00.000Z' },
      ],
      updatedAt: '2026-11-15T06:00:00.000Z',
    },
  },
}
