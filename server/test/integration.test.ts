import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { S3Client, CreateBucketCommand } from '@aws-sdk/client-s3'
import { migrate, pool } from '../db.ts'
import { createApp } from '../index.ts'
import { digest } from '../auth.ts'

let app, server, base, cookie
const email = 'tester@mightyblessing.com'
async function request(path, method = 'GET', body?, headers = {}) {
  return fetch(base + path, {
    method,
    headers: {
      cookie: cookie || '',
      ...(body && { 'content-type': 'application/json' }),
      ...headers,
    },
    body: body && JSON.stringify(body),
  })
}
before(async () => {
  assert.equal(new URL(process.env.DATABASE_URL).pathname, '/erp_verify')
  await migrate()
  await migrate()
  const s3 = new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: true,
  })
  await s3.send(
    new CreateBucketCommand({ Bucket: process.env.EVIDENCE_BUCKET }),
  )
  app = createApp()
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  base = 'http://127.0.0.1:' + server.address().port
  process.env.APP_ORIGIN = base
})
after(async () => {
  await app?.locals.closeChanges()
  server?.closeAllConnections()
  await new Promise((r) => server.close(r))
  await pool.end()
})
test('로그인, OTP 재사용 차단, 문서 충돌, 파일 원본, MCP와 로그아웃', async () => {
  assert.equal((await request('/api/docs/events')).status, 401)
  const hash = createHmac('sha256', process.env.AUTH_SECRET)
    .update(email + '123456')
    .digest('hex')
  await pool.query(
    "insert into login_challenges(email,digest,link_digest,expires) values($1,$2,$3,now()+interval '1 minute')",
    [email, hash, digest('test')],
  )
  const login = await request('/api/auth/verify', 'POST', {
    email,
    code: '123456',
  })
  assert.equal(login.status, 200)
  cookie = login.headers.get('set-cookie').split(';')[0]
  assert.equal(
    (await request('/api/auth/verify', 'POST', { email, code: '123456' }))
      .status,
    401,
  )
  const { user } = await login.json()
  assert.equal(
    (await request('/api/docs/config/roles', 'PUT', { data: {} })).status,
    403,
  )
  assert.equal(
    (
      await request('/api/docs/profiles/' + user.id, 'PUT', {
        data: { name: 'tester' },
      })
    ).status,
    200,
  )
  assert.equal(
    (
      await request('/api/docs/profiles/' + user.id, 'PUT', {
        data: { name: 'stale' },
      })
    ).status,
    409,
  )
  const file = await fetch(base + '/api/evidence/example', {
    method: 'PUT',
    body: 'example',
    headers: { cookie, 'content-type': 'text/plain' },
  })
  assert.equal(file.status, 201)
  const { path } = await file.json()
  const key = encodeURIComponent(path)
  const { url } = await (await request('/api/evidence?path=' + key)).json()
  assert.equal(await (await fetch(url)).text(), 'example')
  assert.equal(
    (await request('/api/evidence?path=' + key, 'DELETE')).status,
    204,
  )
  const tools = await request(
    '/api/mcp',
    'POST',
    { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    { authorization: 'Bearer testtoken' },
  )
  assert.equal((await tools.json()).result.tools.length, 4)
  assert.equal((await request('/api/logout', 'POST', {})).status, 204)
  assert.equal((await request('/api/docs/events')).status, 401)
})

test('정산 결재 순서와 중복 지급의 원자성', async () => {
  async function member(name) {
    const uid = (
      await pool.query(
        'insert into members(email,name) values($1,$2) returning uid',
        [name + '@example.test', name],
      )
    ).rows[0].uid
    await pool.query(
      "insert into sessions values($1,$2,now()+interval '1 hour')",
      [digest(name), uid],
    )
    return { uid, cookie: 'erp_session=' + name }
  }
  const a = await member('acct1'),
    b = await member('acct2'),
    ceo = await member('ceo'),
    t = await member('team')
  async function seed(col, id, data) {
    await pool.query('insert into docs(collection,id,data) values($1,$2,$3)', [
      col,
      id,
      data,
    ])
  }
  await seed('config', 'roles', {
    map: { [a.uid]: 'accounting', [b.uid]: 'accounting', [ceo.uid]: 'ceo' },
  })
  await seed('people', 'one', { uid: t.uid })
  await seed('people', 'reviewer', { uid: a.uid })
  await seed('banks', 'main-bank', { name: 'test' })
  await seed('events', 'show', {
    status: 'submitted',
    rev: 2000000,
    members: [{ n: 'team', pid: 'one', days: 1, d2: 1, d3: 1, fix: 0 }, { pid: 'reviewer', fix: 0 }],
  })
  let round
  async function approve(m, kind, version?) {
    return request(
      '/api/docs/approvals/show__' + kind + '__' + m.uid,
      'PUT',
      { data: { eventId: 'show', kind, uid: m.uid, round }, version },
      { cookie: m.cookie },
    )
  }
  assert.equal((await approve(ceo, 'ceo')).status, 403)
  const approval = await approve(a, 'accounting')
  assert.equal(approval.status, 200)
  assert.equal((await approve(b, 'reject')).status, 200)
  const draft = (
    await pool.query(
      "select data,version from docs where collection='events' and id='show'",
    )
  ).rows[0]
  assert.equal(draft.data.status, 'draft')
  assert.equal(
    (
      await request(
        '/api/docs/events/show',
        'PUT',
        {
          ...draft,
          data: { ...draft.data, status: 'submitted', name: '재상신' },
        },
        { cookie: t.cookie },
      )
    ).status,
    200,
  )
  const events = (
    await pool.query("select id,data from docs where collection='events'")
  ).rows
  const approvals = (
    await pool.query("select data from docs where collection='approvals'")
  ).rows
  const { currentApprovals } = await import('../slack.ts')
  round = events.find(e => e.id === 'show').data.approvalRound
  assert.ok(round)
  assert.deepEqual(currentApprovals(events, approvals).map(a => a.data.kind), ['submit'])
  assert.equal(
    (await approve(a, 'accounting', (await approval.json()).version)).status,
    200,
  )
  assert.equal((await approve(t, 'confirm')).status, 403)
  assert.equal((await approve(b, 'accounting')).status, 200)
  assert.equal((await approve(a, 'confirm')).status, 403)
  const note = (uid) => request(
    '/api/docs/approvals/show__note__' + uid + '__n123', 'PUT',
    { data: { eventId: 'show', kind: 'note', uid, note: '확인 요청' } },
    { cookie: t.cookie },
  )
  assert.equal((await note(a.uid)).status, 403)
  assert.equal((await note(t.uid)).status, 200)
  assert.equal((await approve(t, 'confirm')).status, 200)
  assert.equal((await approve(ceo, 'ceo')).status, 200)
  async function pay(bank) {
    return request(
      '/api/pay/events/show',
      'POST',
      { bank, on: '2026-12-12', withheld: true },
      { cookie: a.cookie },
    )
  }
  assert.equal((await pay('missing')).status, 400)
  assert.equal(
    (
      await pool.query(
        "select data->>'status' s from docs where collection='events' and id='show'",
      )
    ).rows[0].s,
    'submitted',
  )
  const [first, second] = await Promise.all([
    pay('main-bank'),
    pay('main-bank'),
  ])
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  const entries = await pool.query(
    "select data from docs where collection='ledger' and data->>'src'='ev:show'",
  )
  assert.equal(entries.rowCount, 1)
  // 정상·부분·예외 각 하루의 합계 30만 원에서 원천세 9,900원을 뺀다.
  assert.equal(entries.rows[0].data.amt, 290100)
})

test('구형 링크 전환, PDF 출력, 일급 등급 저장 및 직링크 새로고침', async () => {
  const { chromium } = await import('playwright')
  const { existsSync } = await import('node:fs')
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : undefined,
  })
  try {
    const ctx = await browser.newContext()
    const called = []
    ctx.on('request', (r) => called.push(r.url()))
    await ctx.addCookies([{ name: 'erp_session', value: 'team', url: base }])
    const page = await ctx.newPage()
    await page.goto(base + '/settle/show', { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('.main')
    assert.equal(new URL(page.url()).pathname, '/settle/show')
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('.main')
    await pool.query(
      "insert into docs(collection,id,data) values('docs','print-test',$1)",
      [
        {
          type: 'official',
          title: '공문 출력 검증',
          subject: '공문 출력 검증',
          status: 'approved',
          steps: [{ uid: 'team', state: 'approved' }],
        },
      ],
    )
    await page.goto(base + '/docs/d/print-test', {
      waitUntil: 'domcontentloaded',
    })
    const download = page.waitForEvent('download', { timeout: 15000 })
    await page
      .getByRole('button', { name: 'PDF 저장' })
      .click({ timeout: 8000 })
    const pdf = await download
    const bytes = await (
      await import('node:fs/promises')
    ).readFile(await pdf.path())
    assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
    await pool.query(
      "insert into docs(collection,id,data) values('events','grades',$1)",
      [
        {
          name: '등급 확인',
          status: 'draft',
          mode: 'direct',
          net: 2000000,
          members: [{ n: '팀원', days: 1, fix: 0 }],
        },
      ],
    )
    await page.goto(base + '/old/#settle/grades', {
      waitUntil: 'domcontentloaded',
    })
    await page.waitForSelector('select.dsel')
    assert.equal(new URL(page.url()).pathname, '/settle/grades')
    await page.locator('select.dsel').nth(1).selectOption('1')
    await page.locator('select.dsel').nth(2).selectOption('1')
    await page.getByRole('button', { name: '계산 설정' }).click()
    const gradeSaved = page.waitForResponse(
      (response) => {
        const req = response.request()
        return (
          req.method() === 'PUT' &&
          req.url().endsWith('/events/grades') &&
          Number(req.postDataJSON().data.rate2) === 120000
        )
      },
      { timeout: 6000 },
    )
    await page.locator('#evRate2').fill('120000', { timeout: 5000 })
    assert.equal((await gradeSaved).status(), 200)
    await page.waitForFunction(
      () => document.querySelector('tbody')?.innerText.includes('320,000'),
      null,
      { timeout: 5000 },
    )
    const stored = (
      await pool.query(
        "select data from docs where collection='events' and id='grades'",
      )
    ).rows[0].data
    assert.equal(Number(stored.rate2), 120000)
    assert.equal(Number(stored.members[0].d3), 1)
    assert.equal(
      called.some((url) => /supabase\.co|vercel\.app/.test(url)),
      false,
    )
  } finally {
    await browser.close()
  }
})

test('메일 발송·외부 허용 명단·링크 한 번 사용', async () => {
  const { SMTPServer } = await import('smtp-server')
  const messages = []
  const smtp = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    onData(stream, session, callback) {
      let text = ''
      stream.on('data', (chunk) => (text += chunk))
      stream.on('end', () => {
        messages.push(text)
        callback()
      })
    },
  })
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r))
  process.env.SMTP_URL = 'smtp://127.0.0.1:' + smtp.server.address().port
  process.env.MAIL_FROM = 'erp@example.test'
  try {
    const email = 'external@example.test'
    assert.equal(
      (await request('/api/auth/email', 'POST', { email })).status,
      202,
    )
    assert.equal(messages.length, 0)
    await pool.query('insert into allowed_emails(email) values($1)', [email])
    assert.equal(
      (await request('/api/auth/email', 'POST', { email })).status,
      202,
    )
    assert.equal(messages.length, 1)
    const decoded = Buffer.from(
      messages[0]
        .split(/\r?\n\r?\n/)
        .slice(1)
        .join('\n')
        .trim(),
      'base64',
    ).toString()
    const link =
      /email_token=([\w-]+)/.exec(decoded)?.[1] ||
      /email_token=([\w-]+)/.exec(
        messages[0].replace(/=\r?\n/g, '').replace(/=3D/g, '='),
      )?.[1]
    assert.ok(link)
    assert.equal(
      (await request('/api/auth/verify', 'POST', { link })).status,
      200,
    )
    assert.equal(
      (await request('/api/auth/verify', 'POST', { link })).status,
      401,
    )
  } finally {
    await new Promise((r) => smtp.close(r))
  }
})

test('Slack 이벤트 서명, 동일 이벤트 중복, 한국시간 예약 슬롯', async () => {
  process.env.SLACK_SIGNING_SECRET = 'local-test-signing-key'
  process.env.SLACK_BOT_TOKEN = 'local-only'
  process.env.SLACK_WEBHOOK_URL = 'local-only'
  process.env.SLACK_SCHEDULE_ENABLED = 'true'
  const ts = String(Math.floor(Date.now() / 1000))
  const body = JSON.stringify({
    type: 'event_callback',
    event_id: 'test-event',
    event: { type: 'message', text: '지출 검증' },
  })
  const signature =
    'v0=' +
    createHmac('sha256', process.env.SLACK_SIGNING_SECRET)
      .update('v0:' + ts + ':' + body)
      .digest('hex')
  async function post(sig) {
    return fetch(base + '/api/slack/events', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-slack-request-timestamp': ts,
        'x-slack-signature': sig,
      },
      body,
    })
  }
  assert.equal((await post('')).status, 401)
  assert.equal((await post(signature)).status, 200)
  assert.equal((await post(signature)).status, 200)
  assert.equal(
    (await pool.query("select * from slack_jobs where id='test-event'"))
      .rowCount,
    1,
  )
  await pool.query("update slack_jobs set done=true where id='test-event'")
  const { tick } = await import('../jobs.ts')
  const monday = new Date('2026-12-14T00:01:00Z')
  // Inspect queued slots without sending a single external request.
  const previousFetch = globalThis.fetch
  globalThis.fetch = async () => Response.json({ok:false})
  try {
  await tick(monday).catch(() => {})
  await tick(monday).catch(() => {})
  await tick(new Date('2026-12-13T00:00:00Z')).catch(() => {})
  await tick(new Date('2026-12-14T10:00:00Z')).catch(() => {})
  await tick(new Date('2026-12-14T10:59:59Z')).catch(() => {})
  await tick(new Date('2026-12-14T11:00:00Z')).catch(() => {})
  } finally {
    globalThis.fetch = previousFetch
    for (const key of ['SLACK_SIGNING_SECRET','SLACK_BOT_TOKEN','SLACK_WEBHOOK_URL','SLACK_SCHEDULE_ENABLED'])
      delete process.env[key]
  }
  const kinds = (
    await pool.query(
      "select id from slack_jobs where kind in ('nag','digest') order by id",
    )
  ).rows.map((r) => r.id)
  assert.deepEqual(kinds, [
    'digest2026-12-13T09',
    'digest2026-12-14T09',
    'nag2026-12-14T09',
    'nag2026-12-14T19',
  ])
})

test('데이터·파일 이관 미리보기와 재실행 및 누락 감지', async () => {
  const { transfer } = await import('../transfer.ts')
  const fs = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = await fs.mkdtemp(join(tmpdir(), 'erp-fixture-'))
  try {
    const tables = {}
    for (const [table, cols] of Object.entries({
      members: 'uid,email,name,role,created_at',
      google_identities: 'subject,uid',
      allowed_emails: 'email,note,created_at',
      docs: 'collection,id,data,updated_at,updated_by',
    })) {
      const fields = cols
        .split(',')
        .map((c) =>
          c.endsWith('_at')
            ? 'to_char(' +
              c +
              ' at time zone \'UTC\',\'YYYY-MM-DD"T"HH24:MI:SS.US"Z"\') as ' +
              c
            : c,
        )
      tables[table] = (
        await pool.query('select ' + fields.join(',') + ' from ' + table)
      ).rows
    }
    const bytes = Buffer.from('증빙 원본'),
      sha256 = digest(bytes)
    const file = {
      path: 'old/example',
      bytes: bytes.length,
      sha256,
      owner_uid: tables.members[0].uid,
      content_type: 'text/plain',
    }
    tables.docs.push({
      collection: 'docs',
      id: 'imported',
      updated_by: file.owner_uid,
      updated_at: '2026-12-12T00:00:00.000Z',
      data: { attachments: [{ p: file.path, n: 'old.txt' }] },
    })
    const snapshot = { format: 1, tables, files: [file] }
    await fs.mkdir(join(dir, 'objects'))
    await fs.writeFile(join(dir, 'manifest.json'), JSON.stringify(snapshot))
    await fs.writeFile(join(dir, 'objects', sha256), bytes)
    const stage = async (files, expected) => {
      await fs.writeFile(
        join(dir, 'manifest.json'),
        JSON.stringify({ ...snapshot, files }),
      )
      await assert.rejects(transfer(dir, 'apply'), expected)
    }
    tables.docs.push({
      collection: 'ledger',
      id: 'invalid-amount',
      data: { dir: 'out', amt: 'invalid' },
    })
    await stage([file], /Invalid ledger amount/)
    tables.docs.pop()
    const event = {
      collection: 'events', id: 'imported-member', updated_by: file.owner_uid,
      updated_at: '2026-12-12T00:00:00.000Z',
      data: { members: [{ n: '예시', p: '사전 준비', files: [{ p: 'missing', n: 'proof' }] }] },
    }
    tables.docs.push(event)
    await stage([file], /Missing evidence reference/)
    event.data.members[0].files[0].p = file.path
    await stage([], /Missing evidence reference/)
    await stage([file, file], /Repeated evidence/)
    await stage([{ ...file, path: '_provision/input' }], /Unsupported evidence/)
    await stage([{ ...file, owner_uid: 'missing' }], /Unknown evidence owner/)
    await stage([{ ...file, bytes: 0 }], /Snapshot file mismatch/)
    await fs.writeFile(join(dir, 'manifest.json'), JSON.stringify(snapshot))
    const { PutObjectCommand, DeleteObjectCommand } =
      await import('@aws-sdk/client-s3')
    const s3 = new S3Client({
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: true,
    })
    const Bucket = process.env.EVIDENCE_BUCKET
    await s3.send(
      new PutObjectCommand({
        Bucket,
        Key: '_provision/template.yml',
        Body: 'reserved',
      }),
    )
    await transfer(dir, 'preview')
    assert.equal(
      (await pool.query("select 1 from docs where id='imported'")).rowCount,
      0,
    )
    await transfer(dir, 'apply')
    await transfer(dir, 'apply')
    await transfer(dir, 'verify')
    const { storeEvidence } = await import('../files.ts')
    await assert.rejects(
      storeEvidence(
        file.path,
        Buffer.from('replacement'),
        'text/plain',
        file.owner_uid,
      ),
    )
    await transfer(dir, 'verify')
    await s3.send(
      new PutObjectCommand({ Bucket, Key: 'unexpected', Body: 'extra' }),
    )
    await assert.rejects(transfer(dir, 'verify'), /Additional target object/)
    for (const Key of ['unexpected', '_provision/template.yml'])
      await s3.send(new DeleteObjectCommand({ Bucket, Key }))
    await fs.writeFile(
      join(dir, 'manifest.json'),
      JSON.stringify({ ...snapshot, files: [] }),
    )
    await assert.rejects(transfer(dir, 'verify'), /Missing evidence/)
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

test('Google OIDC 콜백 상태·검증 메일·기존 UID 유지', async () => {
  const oidc = await import('openid-client')
  const { generateKeyPairSync, sign } = await import('node:crypto')
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const provider = new oidc.Configuration(
    {
      issuer: 'https://issuer.example.test',
      authorization_endpoint: 'https://issuer.example.test/auth',
      token_endpoint: 'https://issuer.example.test/token',
    },
    'local-client',
    'secret',
  )
  let verified = true
  provider[oidc.customFetch] = async (_url, options) => {
    assert.ok(new URLSearchParams(options.body.toString()).get('code_verifier'))
    const now = Math.floor(Date.now() / 1000)
    const claims = {
      sub: 'subject',
      iss: 'https://issuer.example.test',
      aud: 'local-client',
      exp: now + 60,
      iat: now,
      email,
      email_verified: verified,
    }
    const body = [{ alg: 'RS256' }, claims]
      .map((obj) => Buffer.from(JSON.stringify(obj)).toString('base64url'))
      .join('.')
    const jwt =
      body +
      '.' +
      sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')
    return Response.json({
      token_type: 'Bearer',
      access_token: 'opaque',
      expires_in: 60,
      id_token: jwt,
    })
  }
  const oauth = createApp({ googleProvider: async () => provider }).listen(
    0,
    '127.0.0.1',
  )
  await new Promise((r) => oauth.once('listening', r))
  const host = 'http://127.0.0.1:' + oauth.address().port
  try {
    async function flow() {
      const start = await fetch(host + '/api/auth/google', {
        redirect: 'manual',
      })
      const location = new URL(start.headers.get('location')),
        state = location.searchParams.get('state')
      assert.equal(location.searchParams.get('code_challenge_method'), 'S256')
      return fetch(
        host + '/api/auth/google/callback?code=sample&state=' + state,
        {
          redirect: 'manual',
          headers: { cookie: start.headers.get('set-cookie').split(';')[0] },
        },
      )
    }
    const response = await flow()
    assert.equal(response.status, 302)
    const session = response.headers
      .getSetCookie()
      .find((c) => c.startsWith('erp_session='))
      .split(';')[0]
    const current = await (
      await fetch(host + '/api/session', { headers: { cookie: session } })
    ).json()
    assert.equal(
      current.user.id,
      (await pool.query('select uid from members where email=$1', [email]))
        .rows[0].uid,
    )
    verified = false
    assert.equal((await flow()).status, 403)
  } finally {
    oauth.closeAllConnections()
    await new Promise((r) => oauth.close(r))
  }
})

test('서명된 Slack 영수증이 기존 사용자 지출결의서와 증빙으로 한 번 이관됨', async () => {
  const { receiptToExpense } = await import('../slack.ts')
  const orig = globalThis.fetch,
    oldToken = process.env.SLACK_BOT_TOKEN
  process.env.SLACK_BOT_TOKEN = 'local-only'
  await pool.query(
    "insert into docs(collection,id,data) values('config','slack',$1) on conflict(collection,id) do update set data=excluded.data",
    [{ cmdCh: 'receipts' }],
  )
  const messages = []
  globalThis.fetch = async (url, options) => {
    const u = new URL(url)
    if (u.hostname === 'files.slack.com') return new Response('receipt bytes')
    if (u.hostname === 'slack.com') {
      if (u.pathname.endsWith('/users.info'))
        return Response.json({ ok: true, user: { profile: { email } } })
      if (u.pathname.endsWith('/conversations.info'))
        return Response.json({ ok: true, channel: { name: 'receipts' } })
      if (u.pathname.endsWith('/chat.postMessage')) messages.push(options.body)
      return Response.json({ ok: true })
    }
    return orig(url, options)
  }
  try {
    const event = {
      user: 'U0',
      channel: 'C0',
      text: '지출 테스트상점 12500 급식',
      ts: '1000',
      files: [
        {
          url_private: 'https://files.slack.com/file',
          filetype: 'png',
          name: 'receipt.png',
          mimetype: 'image/png',
        },
      ],
    }
    await receiptToExpense(event, 'receipt-sample')
    await receiptToExpense(event, 'receipt-sample')
    const { rows } = await pool.query(
      "select data from docs where collection='docs' and data->'fromSlack'->>'eventId'='receipt-sample'",
    )
    assert.equal(rows.length, 1)
    assert.equal(rows[0].data.items[0].price, 12500)
    assert.equal(messages.length, 1)
    const { rows: files } = await pool.query(
      "select * from evidence where content_type='image/png'",
    )
    assert.equal(files.length, 1)
    assert.equal(files[0].owner_uid, rows[0].data.drafter)
  } finally {
    globalThis.fetch = orig
    if (oldToken) process.env.SLACK_BOT_TOKEN = oldToken
    else delete process.env.SLACK_BOT_TOKEN
  }
})

test('15 MiB 한도와 증빙 삭제 권한', async () => {
  const url = base + '/api/evidence/size-test'
  const upload = (size) =>
    fetch(url, {
      method: 'PUT',
      headers: {
        cookie: 'erp_session=team',
        'content-type': 'application/octet-stream',
      },
      body: Buffer.alloc(size),
    })
  const accepted = await upload(15 * 1024 * 1024)
  assert.equal(accepted.status, 201)
  assert.equal((await upload(15 * 1024 * 1024 + 1)).status, 413)
  const path = encodeURIComponent((await accepted.json()).path)
  assert.equal(
    (
      await request('/api/evidence?path=' + path, 'DELETE', undefined, {
        cookie: 'erp_session=acct1',
      })
    ).status,
    403,
  )
  const signed = await (
    await request('/api/evidence?path=' + path, 'GET', undefined, {
      cookie: 'erp_session=team',
    })
  ).json()
  assert.equal(new URL(signed.url).searchParams.get('X-Amz-Expires'), '600')
})

test('SSE 재연결 뒤 다른 브라우저의 문서 수정·삭제 반영', async () => {
  const { chromium } = await import('playwright')
  const { existsSync } = await import('node:fs')
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : undefined,
  })
  try {
    const ctx = await browser.newContext()
    await ctx.addCookies([{ name: 'erp_session', value: 'team', url: base }])
    const page = await ctx.newPage()
    await page.goto(base, { waitUntil: 'domcontentloaded' })
    await page.evaluate(async () => {
      window.seen = []
      window.erpClient
        .channel('test')
        .on('changes', {}, (e) =>
          window.seen.push([e.eventType, (e.new || e.old).id]),
        )
        .subscribe()
      await window.erpClient
        .from('docs')
        .select('id,data')
        .eq('collection', 'people')
    })
    const targeted = page.waitForRequest(
      base + '/api/docs/people?id=live-test',
      { timeout: 5000 },
    )
    const writer = { cookie: 'erp_session=acct2' }
    const path = '/api/docs/people/live-test'
    const saved = await request(
      path,
      'PUT',
      { data: { name: 'first' } },
      writer,
    )
    assert.equal(saved.status, 200)
    await page.waitForFunction(() =>
      window.seen.some((e) => e[1] === 'live-test'),
    )
    await targeted
    await ctx.setOffline(true)
    const updated = await request(
      path,
      'PUT',
      { data: { name: 'second' }, version: (await saved.json()).version },
      writer,
    )
    assert.equal(updated.status, 200)
    assert.equal(
      (
        await request(
          path,
          'DELETE',
          { version: (await updated.json()).version },
          writer,
        )
      ).status,
      204,
    )
    await ctx.setOffline(false)
    await page.waitForFunction(
      () => window.seen.some((e) => e[0] === 'DELETE' && e[1] === 'live-test'),
      null,
      { timeout: 12000 },
    )
  } finally {
    await browser.close()
  }
})

test('지급 후 수입 및 장부 동시 기록·재시도·삭제', async () => {
  const path = '/api/receipts/show/r1',
    data = { on: '2026-12-12', amt: 1000, bank: 'main-bank' }
  const acct = { cookie: 'erp_session=acct1' }
  assert.equal(
    (await request(path, 'PUT', data, { cookie: 'erp_session=team' })).status,
    403,
  )
  assert.equal(
    (await request(path, 'PUT', { ...data, bank: 'missing' }, acct)).status,
    400,
  )
  for (const result of await Promise.all([
    request(path, 'PUT', data, acct),
    request(path, 'PUT', data, acct),
  ]))
    assert.equal(result.status, 204)
  const rows = () =>
    pool.query(
      "select * from docs where collection='ledger' and data->>'src'='rev:show:r1'",
    )
  assert.equal((await rows()).rowCount, 1)
  assert.equal((await request(path, 'DELETE', undefined, acct)).status, 204)
  assert.equal((await rows()).rowCount, 0)
})

test('원본 형식 내보내기와 독립 DB·버킷 복원 대조', async () => {
  const { extract } = await import('../transfer.ts')
  const { mkdtemp, readFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const run = promisify(execFile)
  const root = await mkdtemp(join(tmpdir(), 'mb-erp-transfer-')),
    dir = join(root, 'snapshot')
  try {
    await pool.query(
      "create schema auth; create schema storage; create view auth.users as select uid as id from members; create view auth.identities as select uid as user_id,subject as provider_id,jsonb_build_object('sub',subject) as identity_data,'google'::text as provider from google_identities; create table storage.objects(name text,owner uuid,owner_id text,metadata jsonb,bucket_id text)",
    )
    await pool.query(
      "insert into storage.objects select path,owner_uid,null,jsonb_build_object('size',bytes,'mimetype',content_type),'evidence' from evidence",
    )
    const inventory = await pool.query(
      await readFile('deploy/source-inventory.sql', 'utf8'),
    )
    assert.equal(inventory[3].rows[0].read_only, 'on')
    assert.equal(inventory[3].rows[0].missing_members, '0')
    assert.equal(inventory[4].rows[0].missing_authors, '0')
    assert.equal(inventory[5].rows[0].missing_owners, '0')
    process.env.SOURCE_DATABASE_URL = process.env.DATABASE_URL
    process.env.SOURCE_STORAGE_ORIGIN = 'https://snapshot.example.test'
    const s3 = new S3Client({
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: true,
    })
    const { GetObjectCommand } = await import('@aws-sdk/client-s3')
    await extract(dir, async (url) => {
      const key = decodeURIComponent(
        url.pathname.slice('/storage/v1/object/authenticated/evidence/'.length),
      )
      const object = await s3.send(
        new GetObjectCommand({ Bucket: process.env.EVIDENCE_BUCKET, Key: key }),
      )
      return new Response(await object.Body.transformToByteArray())
    })
    const snapshot = JSON.parse(
      await readFile(join(dir, 'manifest.json'), 'utf8'),
    )
    assert.ok(
      snapshot.tables.members.length &&
        snapshot.tables.docs.length &&
        snapshot.files.length,
    )
    await pool.query('create database erp_restore')
    const url = new URL(process.env.DATABASE_URL)
    url.pathname = '/erp_restore'
    const env = {
      ...process.env,
      DATABASE_URL: String(url),
      EVIDENCE_BUCKET: 'erp-restored',
    }
    await s3.send(new CreateBucketCommand({ Bucket: env.EVIDENCE_BUCKET }))
    await run(process.execPath, ['server/index.ts', 'migrate'], { env })
    for (const mode of ['preview', 'apply', 'apply', 'verify'])
      await run(process.execPath, ['server/transfer.ts', mode, dir], { env })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('구형 문서 반려·다시 작성·취소 권한과 지급수단별 전표', async () => {
  const author = { cookie: 'erp_session=team' },
    acct = { cookie: 'erp_session=acct1' }
  const uid = async (headers) =>
    (await (await request('/api/session', 'GET', undefined, headers)).json())
      .user.id
  const drafter = await uid(author),
    reviewer = await uid(acct)
  for (const [method, way] of Object.entries({
    bank: '계좌이체',
    card: '마블 법인카드',
    adv: '개인 대납 (돌려받기)',
    cash: '현금',
  })) {
    const id = 'expense-' + method
    let version
    async function save(headers, status, state, expected = 200) {
      const data = {
        drafter,
        status,
        method,
        type: 'expense',
        items: [{ qty: 2, price: 1100 }],
        steps: [{ uid: reviewer, state }],
      }
      const response = await request(
        '/api/docs/docs/' + id,
        'PUT',
        { data, version },
        headers,
      )
      assert.equal(response.status, expected)
      if (response.ok) version = (await response.json()).version
    }
    await save(author, 'submitted', 'pending')
    await save(acct, 'rejected', 'rejected')
    await save(acct, 'draft', 'pending', 403)
    await save(author, 'draft', 'pending')
    await save(author, 'submitted', 'pending')
    await save(author, 'canceled', 'pending')
    await save(author, 'draft', 'pending')
    await save(author, 'submitted', 'pending')
    await save(acct, 'submitted', 'approved')
    assert.equal(
      (
        await request(
          '/api/pay/docs/' + id,
          'POST',
          { on: '2026-12-12', bank: 'main-bank' },
          acct,
        )
      ).status,
      200,
    )
    const ledger = (
      await pool.query(
        "select data from docs where collection='ledger' and data->>'src'=$1",
        ['doc:' + id],
      )
    ).rows
    assert.equal(ledger.length, 1)
    assert.equal(ledger[0].data.way, way)
    assert.equal(ledger[0].data.amt, 2200)
  }
})

test('두 정산 화면의 동시 편집에서 먼저 저장한 금액 보존 및 단건 조회', async () => {
  const { chromium } = await import('playwright')
  const { existsSync } = await import('node:fs')
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : undefined,
  })
  try {
    await pool.query(
      "insert into docs(collection,id,data) values('events','race',$1)",
      [
        {
          name: '동시편집',
          status: 'draft',
          mode: 'calc',
          rev: 100,
          members: [],
        },
      ],
    )
    async function openEditor(user) {
      const ctx = await browser.newContext()
      await ctx.addCookies([{ name: 'erp_session', value: user, url: base }])
      const page = await ctx.newPage()
      const ready = page.waitForResponse(
        (r) => r.url() === base + '/api/changes',
      )
      await page.goto(base + '/settle/race', { waitUntil: 'domcontentloaded' })
      await ready
      await page.locator('#evRev').waitFor({ timeout: 5000 })
      await page.waitForFunction(
        () => window.erpClient.version('events', 'race') === '1',
      )
      return page
    }
    const [first, second] = await Promise.all([
      openEditor('team'),
      openEditor('acct2'),
    ])
    // 이전 회차에서 승인한 회계 담당자도 재상신 후 다시 승인할 수 있다.
    const reviewer = (
      await pool.query(
        "select uid from members where email='acct2@example.test'",
      )
    ).rows[0].uid
    const approvalId = 'round-test__accounting__' + reviewer
    await pool.query(
      "insert into docs(collection,id,data) values('events','round-test',$1),('approvals',$2,$3)",
      [
        {
          name: '재상신 검증',
          status: 'submitted',
          members: [],
          approvalRound: 'new',
        },
        approvalId,
        {
          eventId: 'round-test',
          uid: reviewer,
          kind: 'accounting',
          round: 'old',
        },
      ],
    )
    const review = await second.context().newPage()
    await review.goto(base + '/settle/round-test', {
      waitUntil: 'domcontentloaded',
    })
    await review.waitForFunction(
      (id) => window.erpClient.version('approvals', id) === '1',
      approvalId,
      { timeout: 5000 },
    )
    const approved = review.waitForResponse(
      (r) =>
        r.request().method() === 'PUT' &&
        r.url().endsWith('/approvals/' + approvalId),
      { timeout: 6000 },
    )
    await review
      .getByRole('button', { name: '회계 승인', exact: true })
      .click({ timeout: 4000 })
    assert.equal((await approved).status(), 200)
    assert.equal(
      (
        await pool.query(
          "select data from docs where collection='approvals' and id=$1",
          [approvalId],
        )
      ).rows[0].data.round,
      'new',
    )
    await review.close()
    const queries = []
    second.on('request', (r) => {
      if (r.method() === 'GET' && r.url().includes('/api/docs/'))
        queries.push(r.url())
    })
    const saved = first.waitForResponse(
      (r) => r.request().method() === 'PUT' && r.url().endsWith('/events/race'),
    )
    await first.locator('#evRev').fill('200')
    await first.waitForTimeout(350)
    await second.locator('#evRev').fill('300')
    assert.equal((await saved).status(), 200)
    await second.waitForFunction(
      () => window.erpClient.version('events', 'race') === '2',
      null,
      { timeout: 3000 },
    )
    await second
      .getByText('다른 사용자가 수정했습니다.', { exact: false })
      .waitFor({ timeout: 4000 })
    assert.equal(await second.locator('#evRev').inputValue(), '200')
    assert.equal(
      (
        await pool.query(
          "select data from docs where collection='events' and id='race'",
        )
      ).rows[0].data.rev,
      200,
    )
    assert.equal(
      queries.filter((url) => url.endsWith('/events?id=race')).length,
      1,
    )
  } finally {
    await browser.close()
  }
})

test('일급 입력 검증과 상신 후 수정 이력', async () => {
  const writer = { cookie: 'erp_session=team' }
  const path = '/api/docs/events/rate-guard'
  for (const key of ['rate', 'rate2', 'rate3']) {
    for (const value of [-1, '-100000', 0.5, 'abc']) {
      assert.equal(
        (
          await request(
            path,
            'PUT',
            { data: { status: 'draft', [key]: value } },
            writer,
          )
        ).status,
        400,
      )
    }
  }
  const data = { status: 'submitted', rate: 0, rate2: '', rate3: '50,000' }
  const saved = await request(path, 'PUT', { data }, writer)
  assert.equal(saved.status, 200)
  const row = (
    await (
      await request('/api/docs/events?id=rate-guard', 'GET', undefined, writer)
    ).json()
  )[0]
  const changed = await request(path, 'PUT', {
    version: row.version, data: { ...row.data, rate: 1000 },
  }, writer)
  assert.equal(changed.status, 200)
  const {data: edited} = await changed.json()
  assert.notEqual(edited.approvalRound, row.data.approvalRound)
  assert.equal(edited.log.at(-1).fields[0].k, 'rate')
})

test('신·구 링크의 저장 대기, 실패 시 상신 차단, 단가 기본값, 재검토 안내와 합계 열', async () => {
  const { chromium } = await import('playwright')
  const { existsSync } = await import('node:fs')
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : undefined,
  })
  try {
    for (const legacy of [false, true]) {
      for (const fail of [false, true]) {
        const id = 'submit-' + legacy + '-' + fail
        await pool.query(
          "insert into docs(collection,id,data) values('events',$1,$2)",
          [
            id,
            {
              name: id,
              status: 'draft',
              mode: 'direct',
              net: 2000000,
              rate2: 120000,
              members: [{ n: '팀원', d2: 1, fix: 0 }],
            },
          ],
        )
        const ctx = await browser.newContext()
        await ctx.addCookies([
          { name: 'erp_session', value: 'team', url: base },
        ])
        const page = await ctx.newPage()
        page.setDefaultTimeout(4500)
        const endpoint = base + '/api/docs/events/' + id
        const writes = []
        const gate = Promise.withResolvers()
        await page.route(endpoint, async (route) => {
          const data = route.request().postDataJSON().data
          writes.push(data.status)
          if (data.status === 'draft') {
            await gate.promise
            if (fail) return route.fulfill({ status: 500, body: 'test' })
          }
          await route.continue()
        })
        await page.goto(base + (legacy ? '/old/#settle/' : '/settle/') + id, {
          waitUntil: 'domcontentloaded',
        })
        await page.getByRole('button', { name: '계산 설정' }).click()
        const field = page.locator('#evRate2')
        const submit = page.getByRole('button', { name: '결재 올리기' })
        const total = page
          .locator('tfoot tr')
          .filter({ hasText: '합계 · 참가' })
        assert.equal(
          await total.locator('td').first().getAttribute('colspan'),
          '7',
        )
        await field.fill('-1')
        assert.equal(await field.inputValue(), '120000')
        const saving = page.waitForRequest(endpoint)
        await field.fill('')
        // 실패 시나리오는 자동저장이 이미 진행 중일 때 상신한다.
        if (fail) await saving
        await submit.click()
        await saving
        assert.deepEqual(writes, ['draft'])
        gate.resolve()
        if (fail) {
          await page
            .getByText(/저장에 실패|요청 실패/)
            .first()
            .waitFor()
          assert.deepEqual(writes, ['draft'])
        } else {
          await page
            .getByText('금액이나 팀원 정보를 수정하면 회계 검토부터 다시 진행합니다.')
            .waitFor()
          assert.deepEqual(writes, ['draft', 'submitted'])
          assert.ok(await field.isEnabled())
          assert.ok(await page.locator('select.dsel').first().isEnabled())
          assert.equal(await total.locator('td').nth(1).innerText(), '100,000')
        }
        const stored = (
          await pool.query(
            "select data from docs where collection='events' and id=$1",
            [id],
          )
        ).rows[0].data
        assert.equal(stored.status, fail ? 'draft' : 'submitted')
        assert.equal(stored.rate2 ?? '', fail ? 120000 : '')
        await ctx.close()
      }
    }
  } finally {
    await browser.close()
  }
})

test('회계 시트 재입력은 기존 장부 한 줄만 갱신하고 팀원 쓰기는 차단한다', async () => {
  const { chromium } = await import('playwright')
  const { existsSync } = await import('node:fs')
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({
    executablePath: existsSync(chrome) ? chrome : undefined,
  })
  try {
    const ctx = await browser.newContext()
    await ctx.addCookies([{ name: 'erp_session', value: 'acct1', url: base }])
    const page = await ctx.newPage()
    page.setDefaultTimeout(6000)
    page.on('dialog', (dialog) => dialog.accept())
    await page.goto(base + '/acct/import', { waitUntil: 'domcontentloaded' })
    const sheet = page.locator('textarea')
    for (const amount of [12000, 14500]) {
      await sheet.fill(
        '순번\t월별\t날짜\t사업명\t세부항목\t거래처\t사용내역\t입/출금\t금액(원)\t계좌\t결제방법\t대신결제\t비고\n' +
          '9527\t12\t2026-12-12\t운영\t인쇄\t테스트\t검수\t출금\t' +
          amount +
          '\ttest\t카드\t\t',
      )
      const saved = page.waitForResponse(
        (r) =>
          r.request().method() === 'PUT' &&
          r.url().endsWith('/api/docs/ledger/lsh9527'),
      )
      await page.getByRole('button', { name: '장부에 1줄 넣기' }).click()
      assert.equal((await saved).status(), 200)
      await page.waitForFunction(
        () => document.querySelector('textarea')?.value === '',
      )
    }
    const { rows } = await pool.query(
      "select data,version from docs where collection='ledger' and data->>'src'='sheet:9527'",
    )
    assert.equal(rows.length, 1)
    assert.equal(rows[0].data.amt, 14500)
    const denied = await request('/api/docs/ledger/lsh9527', 'PUT', rows[0], {
      cookie: 'erp_session=team',
    })
    assert.equal(denied.status, 403)
  } finally {
    await browser.close()
  }
})

const actor = (name) => ({ cookie: 'erp_session=' + name })
async function actorUid(name) {
  return (await (await request('/api/session', 'GET', undefined, actor(name))).json()).user.id
}

test('동시 최종 결재 시 번호 중복 방지, 기존 번호 보존과 임의 번호 거부', async () => {
  const drafter = await actorUid('team'), uid = await actorUid('acct1')
  async function finalize(i, no = '') {
    const id = 'number-' + i
    const data = { drafter, type: 'official', no, status: 'submitted', steps: [{ uid, state: 'pending' }] }
    const insert = await pool.query(
      "insert into docs(collection,id,data) values ('docs',$1,$2) returning version", [id, data])
    data.steps[0].state = 'approved'
    const save = (no) => request('/api/docs/docs/' + id, 'PUT',
      { version: insert.rows[0].version, data: { ...data, no } }, actor('acct1'))
    assert.equal((await save('임의 번호')).status, 403)
    const approved = await save(no)
    assert.equal(approved.status, 200)
    return (await approved.json()).data.no
  }
  const numbers = await Promise.all(Array.from({length: 8}, (_, i) => finalize(i)))
  assert.equal(new Set(numbers).size, 8)
  for (const no of numbers) assert.match(no, /^마블 제\d{4}\/\d{4}-\d+호$/)
  assert.equal(await finalize('legacy', '기존 공문 120호'), '기존 공문 120호')
})

test('이관 자료의 지난 회차는 Slack 독촉과 지급 승인에서 제외한다', async () => {
  const { currentApprovals } = await import('../slack.ts')
  const id = 'migrated', data = { status: 'submitted', members: [{days: 1}] }
  await pool.query("insert into docs(collection,id,data) values('events',$1,$2)", [id, data])
  const stamps = []
  for (const name of ['acct1', 'acct2', 'ceo', 'team']) {
    const kind = name.startsWith('acct') ? 'accounting' : name === 'team' ? 'submit' : 'ceo'
    const stamp = { eventId: id, kind, uid: await actorUid(name), at: kind === 'submit' ? '2026-12-15' : '2026-12-14' }
    stamps.push({ data: stamp })
    await pool.query("insert into docs(collection,id,data) values('approvals',$1,$2)", [id + name, stamp])
  }
  assert.deepEqual(currentApprovals([{id, data}], stamps).map(s => s.data.kind), ['submit'])
  const pay = () => request('/api/pay/events/' + id, 'POST', {on:'2026-12-16'}, actor('acct1'))
  assert.equal((await pay()).status, 403)
  await pool.query("delete from docs where collection='approvals' and id='migratedteam'")
  assert.equal((await pay()).status, 200)
})

test('상신과 기록은 한 트랜잭션이며 금액 변경 후 이전 회차 승인을 거부한다', async () => {
  const id = 'atomic-submit'
  const createdBy = await actorUid('team')
  const reviewer = await actorUid('acct1')
  const save = (name, row) => request('/api/docs/events/' + id, 'PUT', row, actor(name))
  const draft = await (await save('team', { data: {
    createdBy, status: 'draft', net: 2000000, members: [{days:1}], rate: 100000,
  }})).json()
  draft.data.status = 'submitted'
  assert.equal((await save('acct1', draft)).status, 403)
  // 상신 기록을 쓴 다음 행사 저장만 실패시켜 롤백까지 검증한다.
  await pool.query("alter table docs add constraint fail_submit_test check (id <> 'atomic-submit' or data->>'status' <> 'submitted')")
  try {
    assert.equal((await save('team', draft)).status, 500)
    assert.equal((await pool.query("select 1 from docs where collection='approvals' and data->>'eventId'=$1", [id])).rowCount, 0)
  } finally {
    await pool.query('alter table docs drop constraint fail_submit_test')
  }
  const submitted = await (await save('team', draft)).json()
  const first = submitted.data.approvalRound
  assert.ok(first)
  const approve = (round, version?) => request('/api/docs/approvals/' + id + '__accounting__' + reviewer,
    'PUT', { version, data: { eventId: id, kind: 'accounting', uid: reviewer, round } }, actor('acct1'))
  const accepted = await approve(first)
  assert.equal(accepted.status, 200)
  const {version} = await accepted.json()
  submitted.data.place = '서울'
  const unchanged = await (await save('team', submitted)).json()
  assert.equal(unchanged.data.approvalRound, first)
  unchanged.data.rate = 130000
  unchanged.data.log = []
  assert.equal((await save('ceo', unchanged)).status, 403)
  const changed = await (await save('acct1', unchanged)).json()
  assert.equal(changed.data.log.length, 2)
  assert.equal(changed.data.log.at(-1).by, reviewer)
  assert.notEqual(changed.data.approvalRound, first)
  assert.equal((await approve(first, version)).status, 409)
  assert.equal((await approve(changed.data.approvalRound, version)).status, 200)
})

test('브라우저 회계 승인과 과반 확인 직후 다음 담당자의 알림이 저장된다', async () => {
  const { chromium } = await import('playwright')
  const { existsSync } = await import('node:fs')
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const id = 'notify-flow'
  const createdBy = await actorUid('team')
  const save = await request('/api/docs/events/' + id, 'PUT', { data: {
    name: id, createdBy, status: 'submitted', net: 2000000, members: [{n:'team', pid:'one', days:1}],
  } }, actor('team'))
  assert.equal(save.status, 200)
  const {approvalRound: round} = (await save.json()).data
  const uid = await actorUid('acct1')
  assert.equal((await request('/api/docs/approvals/' + id + '__accounting__' + uid, 'PUT', {
    data: { eventId: id, kind: 'accounting', uid, round },
  }, actor('acct1'))).status, 200)
  const browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined })
  try {
    for (const [name, button, target, text] of [
      ['acct2', '회계 승인', 'team', '내 사례비를 확인해 주세요'],
      ['team', '내 금액 확인했습니다', 'ceo', '최종결재 차례입니다'],
    ]) {
      const ctx = await browser.newContext()
      await ctx.addCookies([{name:'erp_session',value:name,url:base}])
      const page = await ctx.newPage()
      page.setDefaultTimeout(6000)
      await page.route('**/api/slack', route => route.fulfill({ json: { ok:true } }))
      await page.goto(base + '/settle/' + id, {waitUntil:'domcontentloaded'})
      await page.waitForFunction(() => window.erpClient.version('people', 'one'))
      const [notification] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'PUT' &&
          r.url().includes('/api/docs/notifs/') && r.request().postDataJSON().data.text.includes(text)),
        page.getByRole('button', {name:button,exact:true}).click(),
      ])
      assert.equal(notification.status(), 200)
      const row = notification.request().postDataJSON().data
      assert.deepEqual(row.to, [await actorUid(target)])
      assert.equal(row.go.uid, id)
      await ctx.close()
    }
  } finally {
    await browser.close()
  }
})

test('Slack·MCP 미연결 시 API와 예약 차단 및 대기 중인 영수증 보존', async () => {
  const {tick} = await import('../jobs.ts')
  const previous = process.env.MCP_TOKENS
  delete process.env.MCP_TOKENS
  try {
    const headers = actor('team')
    const state = await request('/api/integrations','GET',undefined,headers)
    assert.deepEqual(await state.json(), {
      receipts:false,notifications:false,digest:false,reminders:false,mcp:false,
    })
    assert.equal((await request('/api/integrations')).status,401)
    for (const path of ['/api/slack','/api/slack/events','/api/mcp'])
      assert.equal((await request(path,'POST',{action:'notify'},headers)).status,404)
    await pool.query("insert into slack_jobs(id,kind) values('paused-receipt','receipt')")
    const jobs = async () => (await pool.query("select id, attempts, done from slack_jobs order by id")).rows
    const before = await jobs()
    await tick(new Date('2026-12-21T00:30:00Z'))
    assert.deepEqual(await jobs(),before)
  } finally {
    if (previous) process.env.MCP_TOKENS = previous
  }
})

test('로그인 화면은 설정된 수단만 표시하고 비활성 API는 거부한다', async () => {
  const { chromium } = await import('playwright')
  const { existsSync } = await import('node:fs')
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined })
  const smtp = process.env.SMTP_URL, from = process.env.MAIL_FROM
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    const check = async (email, google) => {
      const methods = await request('/api/auth/methods')
      assert.deepEqual(await methods.json(),{email, google})
      await page.goto(base+'/login',{ waitUntil:'domcontentloaded' })
      await page.getByRole('button',{name:email?'로그인 링크 받기':'구글로 로그인'}).waitFor()
      assert.equal(await page.locator('#mail').count(),Number(email))
      assert.equal(await page.getByRole('button',{name:'구글로 로그인'}).count(),Number(google))
    }
    await check(true,false)
    assert.equal((await request('/api/auth/google')).status,404)
    assert.equal((await request('/api/auth/google/callback')).status,404)
    process.env.GOOGLE_CLIENT_ID = 'local'
    process.env.GOOGLE_CLIENT_SECRET = 'test'
    await check(true,true)
    delete process.env.SMTP_URL
    delete process.env.MAIL_FROM
    await check(false,true)
    for (const path of ['/api/auth/email','/api/auth/verify'])
      assert.equal((await request(path,'POST',{email:'test@example.test'})).status,404)
    await page.context().addCookies([{name:'erp_session',value:'team',url:base}])
    await page.goto(base+'/conf/slack')
    await page.getByText(/슬랙 알림이 꺼져 있어도/).waitFor()
    assert.equal(await page.locator('#slCmd,#slBase').count(),0)
    await page.goto(base+'/old/#docs/print-test')
    await page.getByRole('button',{name:'PDF 저장'}).waitFor()
    assert.equal(new URL(page.url()).pathname,'/docs/d/print-test')
  } finally {
    process.env.SMTP_URL = smtp
    process.env.MAIL_FROM = from
    delete process.env.GOOGLE_CLIENT_ID
    delete process.env.GOOGLE_CLIENT_SECRET
    await browser.close()
  }
})
