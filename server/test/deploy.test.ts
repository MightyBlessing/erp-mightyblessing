import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtemp,
  writeFile,
  readFile,
  mkdir,
  rm,
  access,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

test('공유 서버 자원과 행사 배포 제외 구간의 경계값', () => {
  const r = spawnSync(
    'python3',
    [
      '-B',
      '-c',
      `
from capacity import check_limits, windows
from pathlib import Path
from tempfile import TemporaryDirectory
def blocked(fn,*args):
    try: fn(*args)
    except SystemExit: return
    raise AssertionError(args)
check_limits(6144,2048,384,384,59.9)
check_limits(4096,0,768,0,0)
for vals in [(6143,2048,900,0,0),(4095,0,900,0,0),(8192,0,383,600,0),(8192,0,767,0,0),(8192,0,900,0,60)]:
    blocked(check_limits,*vals)
with TemporaryDirectory() as d:
    p=Path(d)/'blackouts'
    p.write_text('1000 2000')
    windows(759,p)
    blocked(windows,760,p)
    blocked(windows,1500,p)
    windows(2000,p)
`,
    ],
    { cwd: 'deploy', encoding: 'utf8' },
  )
  assert.equal(r.status, 0, r.stderr)
})

test('순차 교체, 자원 부족, 실패 복구와 최초 설치 잠금', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'erp-release-'))
  const file = (name) => join(dir, name)
  try {
    const bin = file('bin')
    await mkdir(bin)
    const fake = async (name, body) =>
      writeFile(join(bin, name), '#!/bin/bash\n' + body + '\n', { mode: 0o700 })
    await fake('flock', 'exit 0')
    await fake('nft', '[[ "$FAIL" != metadata ]]')
    await fake('sleep', 'exit 0')
    await fake('aws', 'echo fake')
    await fake(
      'python3',
      `echo "$*" >> calls
 [[ "$FAIL" != "$2" ]]`,
    )
    await fake(
      'docker',
      `echo "$ERP_SHA $*" >> calls
 if [[ $1 == --config ]]; then shift 2; fi
 case "$*" in
 login*) cat >/dev/null;;
 "image inspect "*) if [[ "$*" == *"$OLD_DIGEST" ]]; then echo "$OLD"; else echo "$ERP_SHA"; fi;;
 "inspect "*) echo "example/erp@$OLD_DIGEST";;
 *" ps -q web"|*" ps -q worker") echo "$CID";;
 *" run --rm --no-deps migrate") [[ "$FAIL" != migrate ]];;
 *" up -d --no-deps web") echo "$ERP_SHA" > serving; [[ "$ERP_SHA" == "$OLD" || "$FAIL" != web ]];;
 *"--no-deps worker") [[ "$ERP_SHA" == "$OLD" || "$FAIL" != worker ]];;
 esac`,
    )
    await fake(
      'curl',
      `echo "$*" >> routes
 live=$(cat serving)
 if [[ "$live" != "$OLD" ]]; then
   [[ "$FAIL" != health ]] || exit 1
   [[ "$FAIL" != public || "$*" != *https* ]] || exit 1
   if [[ "$FAIL" == sha ]]; then live=bad; fi
 fi
 paused=false; if [[ -e control/paused ]]; then paused=true; fi
 echo '{"release":"'"$live"'","paused":'"$paused"',"pending":0}' `,
    )
    await writeFile(
      file('limits.env'),
      'ERP_REPOSITORY=example/erp\nAWS_REGION=test\n',
    )
    const old = 'b'.repeat(40),
      oldDigest = 'sha256:' + 'a'.repeat(64)
    const run = (fail = '', first = false) =>
      spawnSync(
        '/bin/bash',
        [
          resolve('deploy/release.sh'),
          first ? oldDigest : 'sha256:' + 'c'.repeat(64),
          first ? old : 'd'.repeat(40),
        ],
        {
          env: {
            ...process.env,
            PATH: bin + ':' + process.env.PATH,
            ERP_DEPLOY_DIR: dir,
            FAIL: fail,
            OLD: old,
            OLD_DIGEST: oldDigest,
            CID: 'e'.repeat(64),
          },
          encoding: 'utf8',
          timeout: 15000,
        },
      )
    await writeFile(file('hold'), '')
    const locked = run('', true)
    assert.notEqual(locked.status, 0)
    assert.match(locked.stderr, /operator hold/)
    await assert.rejects(access(file('calls')))
    await rm(file('hold'))
    assert.notEqual(run('metadata', true).status, 0)
    await assert.rejects(access(file('calls')))
    const boot = run('', true)
    assert.equal(boot.status, 0, boot.stderr)
    await access(file('control/paused'))
    assert.match(
      await readFile(file('routes'), 'utf8'),
      /--resolve erp\.mightyblessing\.com:443:127\.0\.0\.1/,
    )
    await writeFile(
      file('limits.env'),
      'ERP_REPOSITORY=example/erp\nAWS_REGION=test\nERP_ALB_DNS=test.ap-northeast-2.elb.amazonaws.com\n',
    )
    await rm(file('current'))
    assert.equal(run('', true).status, 0)
    assert.match(
      await readFile(file('routes'), 'utf8'),
      /--connect-to erp\.mightyblessing\.com:443:test\.ap-northeast-2\.elb\.amazonaws\.com:443/,
    )
    await rm(file('bootstrap'))
    await rm(file('control/paused'))
    for (const fail of [
      'before',
      'after',
      'start',
      'migrate',
      'web',
      'health',
      'sha',
      'worker',
      'public',
    ]) {
      await writeFile(file('calls'), '')
      const r = run(fail)
      assert.equal(r.status, 1, fail + ' ' + r.stderr)
      assert.equal((await readFile(file('serving'), 'utf8')).trim(), old)
      assert.equal(
        (await readFile(file('current'), 'utf8')).trim(),
        oldDigest + ' ' + old,
      )
      await assert.rejects(access(file('control/paused')))
      const calls = await readFile(file('calls'), 'utf8')
      if (['before', 'after'].includes(fail))
        assert.doesNotMatch(calls, / stop /)
      else assert.match(calls, /Restored|b{40} compose .* up -d --no-deps web/)
    }
    await writeFile(file('switching'), '')
    await writeFile(file('control/paused'), '')
    assert.equal(run().status, 1)
    await assert.rejects(access(file('switching')))
    await writeFile(file('calls'), '')
    const success = run()
    assert.equal(success.status, 0, success.stderr)
    const calls = await readFile(file('calls'), 'utf8')
    assert.match(
      calls,
      /stop -t 30 worker web[^]*migrate[^]*up -d --no-deps web[^]*--no-deps worker/,
    )
    assert.equal(
      (await readFile(file('serving'), 'utf8')).trim(),
      'd'.repeat(40),
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
