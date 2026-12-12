import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, readFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

test('배포 스크립트의 용량·마이그레이션·웹·작업자 실패 복구 및 연속 배포', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'erp-release-'))
  try {
    const bin = join(dir, 'bin')
    await mkdir(bin)
    async function fake(name, body) {
      await writeFile(join(bin, name), '#!/bin/bash\n' + body + '\n', {
        mode: 0o700,
      })
    }
    await fake('flock', 'exit 0')
    await fake('sleep', 'exit 0')
    await fake('aws', 'echo fake')
    await fake(
      'df',
      'printf "Available\\n%s\\n" "$FREE" | awk \'{print "x x x " $1}\'',
    )
    await fake(
      'docker',
      `echo "$*" >> calls
      case "$*" in
        "login "*) cat >/dev/null;;
        "image inspect "*) echo "$ERP_SHA";;
        *" run --rm --no-deps migrate") [[ "$FAIL" != migrate ]];;
        *"--wait-timeout 60 --no-deps worker") [[ "$FAIL" != worker ]];;
      esac`,
    )
    await fake(
      'curl',
      'echo "$*" >> routes; [[ "$FAIL" != health ]] || exit 1; echo "{\\"release\\":\\"$ERP_SHA\\"}"',
    )
    await fake('nginx', 'exit 0')
    await fake('systemctl', 'exit 0')
    await writeFile(
      join(dir, 'limits.env'),
      'ERP_MIN_FREE_MB=512\nERP_REPOSITORY=example/erp\nAWS_REGION=test\nERP_BLUE_PORT=4101\nERP_GREEN_PORT=4102\n',
    )
    const previous = 'server 127.0.0.1:4101;\n'
    await writeFile(join(dir, 'upstream.conf'), previous)
    const run = (fail = '', free = '1024') =>
      spawnSync(
        '/bin/bash',
        [
          resolve('deploy/release.sh'),
          'sha256:' + 'a'.repeat(64),
          'b'.repeat(40),
        ],
        {
          env: {
            ...process.env,
            PATH: bin + ':' + process.env.PATH,
            ERP_DEPLOY_DIR: dir,
            ERP_DOCKER_ROOT: dir,
            FAIL: fail,
            FREE: free,
          },
          encoding: 'utf8',
        },
      )
    await writeFile(join(dir, 'upstream.conf'), 'server 127.0.0.1:1 down;\n')
    const bootstrap = run()
    assert.equal(bootstrap.status, 0, bootstrap.stderr)
    assert.match(
      await readFile(join(dir, 'routes'), 'utf8'),
      /--resolve erp\.mightyblessing\.com:443:127\.0\.0\.1/,
    )
    await writeFile(join(dir, 'routes'), '')
    const full = run('', '32')
    assert.notEqual(full.status, 0, full.stderr)
    for (const failure of ['migrate', 'health', 'worker']) {
      assert.notEqual(run(failure).status, 0)
      assert.equal(await readFile(join(dir, 'upstream.conf'), 'utf8'), previous)
    }
    const success = run()
    assert.equal(success.status, 0, success.stderr)
    assert.equal(
      await readFile(join(dir, 'upstream.conf'), 'utf8'),
      'server 127.0.0.1:4102;\n',
    )
    assert.doesNotMatch(
      await readFile(join(dir, 'routes'), 'utf8'),
      /--resolve/,
    )
    assert.equal(run().status, 0)
    assert.equal(await readFile(join(dir, 'upstream.conf'), 'utf8'), previous)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
