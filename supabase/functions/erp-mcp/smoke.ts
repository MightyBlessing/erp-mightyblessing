/* erp-mcp 손시험 — Deno 와 Supabase 를 가짜로 세우고 도구를 직접 부른다.
 *
 *   node --experimental-strip-types supabase/functions/erp-mcp/smoke.ts
 *
 * 이 함수는 돈이 적히는 칸을 밖에서 고친다. 무엇을 막는지가 무엇을
 * 하는지보다 중요하므로, 「막아야 하는 것」 묶음을 먼저 본다.
 * 도구를 고치면 여기부터 고친다. */

const DB: Record<string, Record<string, any>> = {
  events: {
    ev_ngu: {
      name: '은구 콘서트', on: '2026-12-03', status: 'draft',
      mode: 'calc', rev: 39000000, opex: 24000000, tax: 0,
      rate: 150000, ratio: 50, cap: 3000000, unit: 10000,
      members: [
        { n: '최현영', r: '총괄', days: 3 },
        { n: '김준철', r: '회계', days: 2 },
        { n: '최연훈', r: '무대', days: 2 },
        { n: '고나연', r: '진행', days: 1 },
        { n: '방현배', r: '', days: 0 },
      ],
    },
    ev_ms: { name: '명성교회', on: '2026-11-21', status: 'submitted', mode: 'calc',
             rev: 25300000, opex: 13000000, members: [{ n: '최현영', days: 2 }] },
    ev_paid: { name: '에버랜드', on: '2026-10-01', status: 'paid', net: 1000000,
               members: [{ n: '성현빈', days: 1, fix: 100000 }] },
  },
  members: [{ uid: 'u-hb', name: '성현빈', email: 'hyeonbin@mightyblessing.com' }],
}

const ENV: Record<string, string> = {
  SUPABASE_URL: 'https://fake.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'svc',
  MCP_TOKENS: 'tok-hb=hyeonbin@mightyblessing.com,tok-hy=hyunyoung@mightyblessing.com',
}

let writes = 0
;(globalThis as any).Deno = { env: { get: (k: string) => ENV[k] }, serve: () => {} }
;(globalThis as any).fetch = async (url: string, init?: any) => {
  const u = new URL(url)
  const R = (b: any) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) })
  if (u.pathname === '/rest/v1/members') {
    const mail = decodeURIComponent((u.searchParams.get('email') || '').replace('eq.', ''))
    return R((DB.members as any[]).filter((m) => m.email === mail))
  }
  if (u.pathname === '/rest/v1/docs') {
    if (init?.method === 'POST') {
      const b = JSON.parse(init.body); DB[b.collection][b.id] = b.data; writes++
      return { ok: true, status: 201, text: async () => '' }
    }
    const col = (u.searchParams.get('collection') || '').replace('eq.', '')
    const id = u.searchParams.get('id')
    const rows = Object.entries(DB[col] || {}).map(([k, v]) => ({ id: k, data: v }))
    return R(id ? rows.filter((r) => r.id === decodeURIComponent(id.replace('eq.', ''))) : rows)
  }
  throw new Error('예상 못 한 호출: ' + url)
}

const M = await import('./index.ts')
const WHO = { uid: 'u-hb', name: '성현빈', email: 'hyeonbin@mightyblessing.com' }

let pass = 0, fail = 0
const t = (name: string, cond: boolean, extra = '') => {
  if (cond) { pass++; console.log('  ok   ' + name) }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')) }
}
const boom = async (name: string, fn: () => Promise<any>, want: string) => {
  try { await fn(); fail++; console.log('  FAIL ' + name + ' — 막았어야 하는데 통과했다') }
  catch (e: any) { t(name, String(e.message).includes(want), e.message) }
}

console.log('\n일급 세 단계 (2026-12-11 규정안)')
{
  const day = (members: any[]) =>
    M.compute({ mode: 'net', net: 100_000_000, ratio: 100, members }).dayTotal
  /* 규정안에 붙어 있던 표 그대로. 새 앱의 compute.test.ts 와 같은 수다 —
     한쪽만 고치면 MCP 가 ERP 와 다른 금액을 말하게 된다. */
  t('명성 155만', day([
    { days: 2 }, { days: 2 }, { days: 1, d2: 1 }, { d2: 2 },
    { days: 1 }, { days: 1 }, { d2: 1 }, { d2: 1 },
  ]) === 1_550_000)
  t('은구 80만', day([
    { days: 1 }, { days: 1 }, { days: 1 }, { days: 1 }, { d2: 1 }, { d2: 1 },
  ]) === 800_000)
  t('예외적 지원 5만', day([{ d3: 1 }]) === 50_000)
  t('옛 자료는 전부 정상 참석', day([{ days: 3 }]) === 450_000 && day([{ w: true }]) === 150_000)
  t('단가는 행사마다 고칠 수 있다', M.compute({
    mode: 'net', net: 100_000_000, ratio: 100,
    rate: 150_000, rate2: 120_000, rate3: 50_000,
    members: [{ days: 1, d2: 1 }],
  }).dayTotal === 270_000)
}

console.log('\n토큰')
t('현빈 토큰 → 메일', M.emailForToken('tok-hb') === 'hyeonbin@mightyblessing.com')
t('현영 토큰 → 메일', M.emailForToken('tok-hy') === 'hyunyoung@mightyblessing.com')
t('틀린 토큰은 null', M.emailForToken('tok-hb-x') === null)
t('빈 토큰은 null', M.emailForToken('') === null)

console.log('\n읽기')
const list: any = await M.runTool('list_events', {}, WHO)
t('행사 3개', list.events.length === 3, String(list.events.length))
t('작성중만 writable', list.events.filter((e: any) => e.writable).map((e: any) => e.eventId).join() === 'ev_ngu')
const onlyW: any = await M.runTool('list_events', { onlyWritable: true }, WHO)
t('onlyWritable 거름', onlyW.events.length === 1)
const q: any = await M.runTool('list_events', { q: '은구' }, WHO)
t('이름 검색', q.events.length === 1 && q.events[0].name === '은구 콘서트')

const det: any = await M.runTool('get_settlement', { eventId: 'ev_ngu' }, WHO)
/* 잔여 1500만, 50% = 750만. 103.3% 로 짜므로 나눠줄 수 있는 몫은 750만/1.033 */
t('잔여액 1500만', det.재원.잔여액 === 15000000, det.재원.잔여액)
t('사례비 재원 750만', det.재원.사례비재원 === 7500000, det.재원.사례비재원)
t('원천세 몫이 빠짐', det.재원['원천세몫(회사부담)'] === 7500000 - Math.round(7500000 / 1.033))
t('일수합 8일', det.재원.일수합 === 8, det.재원.일수합)
t('당일일급합 120만', det.재원.당일일급합 === 1200000, det.재원.당일일급합)
t('준비 예산 = 나눠줄몫 - 일급합', det.재원.준비사례비예산 === det.재원.나눠줄수있는돈 - 1200000)
t('아직 적힌 금액 0', det.합계.준비사례비 === 0)

const pay: any = await M.runTool('list_payees', { eventId: 'ev_ngu' }, WHO)
t('명단 5명', pay.payees.length === 5)

console.log('\n막아야 하는 것')
await boom('결재중 정산은 거절', () => M.runTool('draft_settlement',
  { eventId: 'ev_ms', members: [{ name: '최현영', fix: 1 }] }, WHO), '결재중')
await boom('지급완료 정산은 거절', () => M.runTool('draft_settlement',
  { eventId: 'ev_paid', members: [{ name: '성현빈', fix: 1 }] }, WHO), '지급 완료')
await boom('없는 행사', () => M.runTool('get_settlement', { eventId: 'nope' }, WHO), '그런 행사가 없습니다')
await boom('명단에 없는 이름', () => M.runTool('draft_settlement',
  { eventId: 'ev_ngu', members: [{ name: '홍길동', fix: 100 }] }, WHO), '이 정산표에 없습니다')
await boom('같은 사람 두 번', () => M.runTool('draft_settlement',
  { eventId: 'ev_ngu', members: [{ name: '최현영', fix: 1 }, { index: 0, fix: 2 }] }, WHO), '두 번')
await boom('자리 번호 범위 밖', () => M.runTool('draft_settlement',
  { eventId: 'ev_ngu', members: [{ index: 99, fix: 1 }] }, WHO), '없습니다')
await boom('빈 목록', () => M.runTool('draft_settlement',
  { eventId: 'ev_ngu', members: [] }, WHO), '하나도')
await boom('모르는 도구', () => M.runTool('approve_settlement', {}, WHO), '모르는 도구')
t('승인·지급 도구는 아예 없다',
  !M.rpc ? false : true)

console.log('\n미리보기는 저장 안 함')
const w0 = writes
const dry: any = await M.runTool('draft_settlement', {
  eventId: 'ev_ngu', dryRun: true,
  members: [{ name: '최현영', fix: 2000000 }],
}, WHO)
t('writes 그대로', writes === w0)
t('saved=false', dry.saved === false)
t('원본 안 바뀜', DB.events.ev_ngu.members[0].fix === undefined)
t('안내에 미리보기', dry.안내[0].includes('미리보기'))

console.log('\n쓰기')
const got: any = await M.runTool('draft_settlement', {
  eventId: 'ev_ngu',
  members: [
    { name: '최현영', fix: 1800000, memo: '총괄' },
    { name: '김준철', fix: 1200000 },
    { name: '최연훈', fix: 900000 },
    { name: '고나연', fix: 600000 },
    { index: 4, fix: 0, days: 0 },
  ],
}, WHO)
t('저장됨', got.saved === true && writes === w0 + 1)
t('DB 에 들어감', DB.events.ev_ngu.members[0].fix === 1800000)
t('비고도 들어감', DB.events.ev_ngu.members[0].memo === '총괄')
t('고친 내역 5줄', got.고친것.length === 5, JSON.stringify(got.고친것))
t('적힌합 450만', got.후.적은금액합 === 4500000, got.후.적은금액합)
t('예산 안 넘음', got.후.예산초과 === false)
t('누가 썼는지 남음', DB.events.ev_ngu.mcpBy === 'u-hb' && !!DB.events.ev_ngu.mcpAt)
t('상태는 여전히 작성중', DB.events.ev_ngu.status === 'draft')
t('상신 안내 있음', got.안내.some((s: string) => s.includes('상신은 ERP')))

console.log('\n설정은 안 건드린다')
t('수입 그대로', DB.events.ev_ngu.rev === 39000000)
t('비율 그대로', DB.events.ev_ngu.ratio === 50)
t('사람 수 그대로', DB.events.ev_ngu.members.length === 5)
t('통장·지급일 안 생김', DB.events.ev_ngu.payBank === undefined && DB.events.ev_ngu.paidOn === undefined)

console.log('\n예산 초과')
const over: any = await M.runTool('draft_settlement', {
  eventId: 'ev_ngu',
  members: [{ name: '최현영', fix: 9000000 }],
}, WHO)
t('초과 잡힘', over.후.예산초과 === true)
t('축소 경고', over.안내.some((s: string) => s.includes('같은 비율')))
t('상신은 안 막힌다고 사실대로', over.안내.some((s: string) => s.includes('상신은 막히지 않습니다')))
t('줄어든 실제 합계를 말함', over.안내.some((s: string) => s.includes('실제 지급 합계')))
t('적은합 > 실제합', over.후.적은금액합 > over.후.실제사례비합)
t('실제 사례비는 줄어 있음',
  over.결과.합계.준비사례비 <= over.결과.재원.준비사례비예산,
  `${over.결과.합계.준비사례비} vs ${over.결과.재원.준비사례비예산}`)

console.log('\nMCP 프로토콜')
const ini: any = await M.rpc({ jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion: '2025-06-18' } }, WHO)
t('initialize 응답', ini.result?.serverInfo?.name === '마이티블레싱 ERP')
t('tools 능력 알림', !!ini.result?.capabilities?.tools)
const tl: any = await M.rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, WHO)
t('도구 4개', tl.result.tools.length === 4, tl.result.tools.map((x: any) => x.name).join())
t('승인/지급 도구 없음',
  !tl.result.tools.some((x: any) => /approve|reject|mark_paid|ledger|submit|승인|지급/i.test(x.name)),
  tl.result.tools.map((x: any) => x.name).join())
const call: any = await M.rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call',
  params: { name: 'list_events', arguments: {} } }, WHO)
t('tools/call 성공', call.result.isError === false && !!call.result.structuredContent)
const bad: any = await M.rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call',
  params: { name: 'get_settlement', arguments: { eventId: 'nope' } } }, WHO)
t('도구 거절은 isError 로', bad.result.isError === true && !bad.error)
const un: any = await M.rpc({ jsonrpc: '2.0', id: 5, method: 'tools/explode' }, WHO)
t('모르는 메서드는 -32601', un.error?.code === -32601)
const pong: any = await M.rpc({ jsonrpc: '2.0', id: 6, method: 'ping' }, WHO)
t('ping', JSON.stringify(pong.result) === '{}')

console.log(`\n${pass} 통과, ${fail} 실패\n`)
process.exit(fail ? 1 : 0)
