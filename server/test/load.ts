// Run only through scripts/test-image with isolated, disposable services.
import { promisify } from 'node:util'
import { execFile, execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
const [address, db, web, worker, client] = process.argv.slice(2)
assert.match(address, /^127\.0\.0\.1:\d+$/)
const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8', timeout: 15000 }).trim()
// Sampling must not block the load driver's event loop while requests are timed.
const execAsync = promisify(execFile)
async function probe(...args) {
  const { stdout } = await execAsync('docker', args, { encoding: 'utf8', timeout: 15000 })
  return stdout.trim()
}
const sql = (q, run = docker) =>
  run(
    'exec',
    db,
    'psql',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    'postgres',
    '-d',
    'erp_verify',
    '-Atq',
    '-c',
    q,
  )
assert.equal(sql("select rolconnlimit from pg_roles where rolname='erp_runtime'"), '5')
const ids =
  sql(`insert into members(email,name) select 'user'||i||'@example.test','user'||i from generate_series(1,20) i;
insert into sessions select encode(sha256(convert_to(name,'UTF8')),'hex'),uid,now()+interval '5 hours' from members;
insert into docs(collection,id,data) select 'events',i::text,'{"status":"draft","name":"test","members":[]}' from generate_series(1,100) i;
select uid from members order by substring(name from 5)::int`).split('\n')
const url = 'http://' + address
const cookie = (i) => 'erp_session=user' + (i + 1)
const { transactions } = await import('./transactions.ts')
assert.ok(client && client !== web && client !== worker, 'Separate S3 test client required')
await transactions({ url, ids, cookie, docker, client, sql })
const start = Date.now(),
  duration = Number(process.env.ERP_LOAD_SECONDS) * 1000
const elapsed = () => Date.now() - start
const stream = await fetch(url + '/api/changes', {
  headers: { cookie: cookie(0) },
})
assert.equal(stream.status, 200)
const reader = stream.body.getReader()
async function consume() {
  while (!(await reader.read()).done) {}
}
const reading = consume()
const times = [[], [], []],
  peak = [0, 0]
let samples = 0,
  maxConnections = 0
const phase = () =>
  process.env.ERP_SHARED_TEST === '1'
    ? 1
    : elapsed() < 1800000
      ? 0
      : elapsed() < 2400000
        ? 1
        : 2
async function user(i) {
  let version
  let n = 0
  while (elapsed() < duration) {
    const p = phase()
    if (i < 5 || p === 1) {
      const t = performance.now()
      const op = n++ % 6
      const path = [
        '/api/docs/events',
        '/api/members',
        '/api/docs/profiles/' + ids[i],
        '/api/docs/ledger',
        '/',
        '/erp-client.js',
      ][op]
      const r = await fetch(url + path, {
        headers: { cookie: cookie(i), 'content-type': 'application/json' },
        ...(op === 2
          ? {
              method: 'PUT',
              body: JSON.stringify({
                version,
                data: { name: 'user' + (i + 1), n },
              }),
            }
          : {}),
        signal: AbortSignal.timeout(10000),
      })
      const b = await r.text()
      assert.equal(r.status, 200, path + ' ' + b.slice(0, 80))
      if (op === 2) version = JSON.parse(b).version
      times[p].push(performance.now() - t)
    }
    await wait(1000)
  }
}
async function sample() {
  while (elapsed() < duration) {
    const at = Date.now()
    const sessions = Number(
      await sql(
        "select count(*) from pg_stat_activity where datname=current_database() and usename='erp_runtime' and backend_type='client backend'",
        probe,
      ),
    )
    maxConnections = Math.max(maxConnections, sessions)
    assert.ok(sessions >= 1 && sessions <= 5, 'ERP client sessions: '+sessions)
    const usage = []
    for (const [i, id] of [web, worker].entries()) {
      const [current, high, throttle] = (await probe(
        'exec',
        id,
        'sh',
        '-c',
        (i
          ? 'test $(($(date +%s)-$(stat -c %Y /tmp/erp-worker-heartbeat))) -lt 60 || exit 1; '
          : '') +
          'cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.peak; grep "^nr_throttled " /sys/fs/cgroup/cpu.stat | cut -d" " -f2',
      ))
        .split('\n')
        .map(Number)
      peak[i] = Math.max(peak[i], high)
      usage.push({ current, high, throttle })
    }
    console.log(
      JSON.stringify({
        sec: Math.round(elapsed() / 1000),
        samples: ++samples,
        sessions,
        usage,
        requests: times.map((t) => t.length),
      }),
    )
    await wait(Math.max(0, 5000 - (Date.now() - at)))
  }
}
await Promise.all([sample(), ...ids.map((_, i) => user(i))])
await reader.cancel()
await reading
const p95 = times.map(
  (t) => t.sort((a, b) => a - b)[Math.floor(t.length * 0.95)] || 0,
)
console.log(
  JSON.stringify({
    elapsed: elapsed(),
    samples,
    peak,
    maxConnections,
    p95,
    requests: times.map((t) => t.length),
  }),
)
assert.ok(p95.every((t) => t < 1000))
