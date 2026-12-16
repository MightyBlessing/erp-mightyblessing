import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { request } from 'node:http'

export async function transactions({ url, ids, cookie, docker, client, sql }) {
  docker(
    'exec',
    '-w',
    '/erp/server',
    client,
    'node',
    '--input-type=module',
    '-e',
    `
 import {S3Client, CreateBucketCommand} from '@aws-sdk/client-s3'
 await new S3Client({endpoint:'http://s3:9000',forcePathStyle:true}).send(new CreateBucketCommand({Bucket:'erp-test'}))
 `,
  )
  const [a, b, ceo, team] = ids
  sql(`insert into docs(collection,id,data) values
 ('config','roles','{"map":{"${a}":"accounting","${b}":"accounting","${ceo}":"ceo"}}'),
 ('people','one','{"uid":"${team}"}'),
 ('banks','bank','{"name":"bank"}'),
 ('events','show','{"status":"submitted","rev":2000000,"members":[{"n":"team","pid":"one","days":1,"d2":1,"d3":1,"fix":0}]}')`)
  async function call(i, path, method, body) {
    const res = await fetch(url + '/api/' + path, {
      method,
      headers: {
        cookie: cookie(i),
        authorization: 'Bearer testtoken',
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    const text = await res.text()
    assert.equal(res.status, 200, path + text.slice(0, 100))
    return JSON.parse(text)
  }
  const bytes = Buffer.alloc(15 * 1024 * 1024, 123)
  function slow() {
    let req
    const result = new Promise((resolve, reject) => {
      req = request(
        url + '/api/evidence/test',
        {
          method: 'PUT',
          headers: {
            cookie: cookie(0),
            'content-type': 'application/octet-stream',
            'content-length': bytes.length,
          },
        },
        (res) => {
          let data = ''
          res.on('data', (c) => (data += c))
          res.on('end', () => resolve({ status: res.statusCode, data }))
        },
      )
      req.on('error', reject)
      req.write(bytes.subarray(0, 1))
    })
    return {
      finish() {
        req.end(bytes.subarray(1))
        return result
      },
    }
  }
  const uploads = [slow(), slow()]
  await wait(500)
  const put = (body) =>
    fetch(url + '/api/evidence/test', {
      method: 'PUT',
      headers: {
        cookie: cookie(0),
        'content-type': 'application/octet-stream',
      },
      body,
    })
  const blocked = await put('busy')
  assert.equal(blocked.status, 429)
  assert.equal(blocked.headers.get('retry-after'), '3')
  async function payments() {
    for (const [i, kind] of [
      [0, 'accounting'],
      [1, 'accounting'],
      [3, 'confirm'],
      [2, 'ceo'],
    ]) {
      await call(i, 'docs/approvals/show__' + kind + '__' + ids[i], 'PUT', {
        data: { eventId: 'show', kind, uid: ids[i] },
      })
    }
    await Promise.all(
      [1, 2].map(() =>
        call(0, 'pay/events/show', 'POST', {
          bank: 'bank',
          on: '2026-12-12',
          withheld: true,
        }),
      ),
    )
    assert.equal(
      sql(
        "select count(*) from docs where collection='ledger' and data->>'src'='ev:show'",
      ),
      '1',
    )
  }
  const [files, , mcp] = await Promise.all([
    Promise.all(uploads.map((x) => x.finish())),
    payments(),
    call(0, 'mcp', 'POST', {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_settlement', arguments: { eventId: 'show' } },
    }),
  ])
  assert.ok(
    mcp.result && !mcp.result.isError,
    JSON.stringify(mcp).slice(0, 180),
  )
  function hash(b) {
    return createHash('sha256').update(b).digest('hex')
  }
  for (const file of files) {
    assert.equal(file.status, 201)
    const { path } = JSON.parse(file.data)
    const { url: signed } = await call(
      0,
      'evidence?path=' + encodeURIComponent(path),
      'GET',
      undefined,
    )
    assert.equal(new URL(signed).hostname, 's3')
    const got = docker(
      'exec',
      client,
      'node',
      '--input-type=module',
      '-e',
      `
       import {createHash} from 'node:crypto'
       const response = await fetch(process.argv[1], {redirect:'error'})
       if (response.status !== 200) throw new Error('Evidence HTTP ' + response.status)
       const hash = createHash('sha256')
       for await (const chunk of response.body) hash.update(chunk)
       console.log(hash.digest('hex'))
      `,
      signed,
    )
    assert.equal(got, hash(bytes))
  }
  assert.equal((await put('retry')).status, 201)
  assert.equal((await put(Buffer.alloc(bytes.length + 1))).status, 413)
  console.log(
    'PASS evidence 15MiB x2 + 429/retry/413, checksums, approvals, concurrent payment, settlement MCP',
  )
}
