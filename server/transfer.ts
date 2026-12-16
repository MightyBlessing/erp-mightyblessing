// Run export after writers and scheduled jobs have been paused.
import pg from 'pg'
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  paginateListObjectsV2,
} from '@aws-sdk/client-s3'
import { pool, transaction } from './db.ts'

const hash = (value) => createHash('sha256').update(value).digest('hex')
const tables = {
  members: {
    columns: ['uid', 'email', 'name', 'role', 'created_at'],
    keys: ['uid'],
  },
  google_identities: { columns: ['subject', 'uid'], keys: ['subject'] },
  allowed_emails: { columns: ['email', 'note', 'created_at'], keys: ['email'] },
  docs: {
    columns: ['collection', 'id', 'data', 'updated_at', 'updated_by'],
    keys: ['collection', 'id'],
  },
}
// node-postgres converts timestamps to millisecond Date objects by default.
function fields(columns) {
  return columns
    .map((c) =>
      ['created_at', 'updated_at'].includes(c)
        ? 'to_char(' +
          c +
          " at time zone 'UTC','YYYY-MM-DD" +
          '"T"' +
          'HH24:MI:SS.US' +
          '"Z"' +
          "') as " +
          c
        : c,
    )
    .join(',')
}
function canonicalRow(row) {
  const result = { ...row }
  for (const name of ['created_at', 'updated_at']) {
    if (typeof result[name] === 'string')
      result[name] = result[name].replace(
        /\.(\d{3})Z$/,
        (_, ms) => '.' + ms + '000Z',
      )
  }
  return result
}
export async function extract(dir, readObject = fetch) {
  const source = new pg.Client({
    connectionString: process.env.SOURCE_DATABASE_URL,
  })
  await mkdir(dir, { mode: 0o700 })
  await mkdir(join(dir, 'objects'), { mode: 0o700 })
  await source.connect()
  try {
    await source.query('begin isolation level repeatable read read only')
    const manifest = { format: 1, tables: {}, files: [] }
    for (const [table, { columns, keys }] of Object.entries(tables)) {
      if (table === 'google_identities') {
        manifest.tables[table] = (
          await source.query(
            "select coalesce(identity_data->>'sub',provider_id) as subject,user_id as uid from auth.identities where provider='google' order by 1",
          )
        ).rows
        continue
      }
      const rows = (
        await source.query(
          'select ' +
            fields(columns) +
            ' from public.' +
            table +
            ' order by ' +
            keys.join(','),
        )
      ).rows
      manifest.tables[table] = rows
    }
    const missing = await source.query(
      'select count(*)::integer as n from auth.users u left join public.members m on m.uid=u.id where m.uid is null',
    )
    if (missing.rows[0].n)
      throw new Error(
        'Auth users without matching member rows require reconciliation',
      )
    for (const row of manifest.tables.docs)
      if (row.collection === 'config' && row.id === 'slack') {
        delete row.data.hook
        delete row.data.hook2
        delete row.data.hook3
        if (/^https?:\/\/[^/]+\.vercel\.app(?:\/|$)/i.test(row.data.base || ''))
          delete row.data.base
      }
    const objects = (
      await source.query(
        "select name,coalesce(owner::text,owner_id) as owner_uid,metadata from storage.objects where bucket_id='evidence' order by name",
      )
    ).rows
    const base = new URL(process.env.SOURCE_STORAGE_ORIGIN)
    if (base.protocol !== 'https:')
      throw new Error('HTTPS source storage required')
    for (const object of objects) {
      if (object.name.startsWith('_provision/'))
        throw new Error('Reserved evidence key')
      const path = object.name
        .split('/')
        .map((part) => {
          if (!part || part === '.' || part === '..')
            throw new Error('Unsupported object key')
          return encodeURIComponent(part)
        })
        .join('/')
      const response = await readObject(
        new URL('/storage/v1/object/authenticated/evidence/' + path, base),
        {
          redirect: 'error',
          headers: {
            apikey: process.env.SOURCE_STORAGE_KEY,
            authorization: 'Bearer ' + process.env.SOURCE_STORAGE_KEY,
          },
        },
      )
      if (!response.ok)
        throw new Error('Storage export failed: ' + response.status)
      const bytes = Buffer.from(await response.arrayBuffer()),
        sha256 = hash(bytes)
      if (
        object.metadata?.size != null &&
        Number(object.metadata.size) !== bytes.length
      )
        throw new Error('Object length mismatch')
      await writeFile(join(dir, 'objects', sha256), bytes, { mode: 0o600 })
      manifest.files.push({
        path: object.name,
        owner_uid: object.owner_uid,
        bytes: bytes.length,
        sha256,
        content_type: object.metadata?.mimetype || 'application/octet-stream',
      })
    }
    await source.query('commit')
    await writeFile(join(dir, 'manifest.tmp'), JSON.stringify(manifest), {
      mode: 0o600,
    })
    await rename(join(dir, 'manifest.tmp'), join(dir, 'manifest.json'))
  } finally {
    await source.end()
  }
}
async function snapshotBytes(dir, f) {
  if (!/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error('Invalid checksum')
  const bytes = await readFile(join(dir, 'objects', f.sha256))
  if (hash(bytes) !== f.sha256 || bytes.length !== f.bytes)
    throw new Error('Snapshot file mismatch')
  return bytes
}
export async function transfer(dir, mode) {
  if (!['preview', 'apply', 'verify'].includes(mode))
    throw new Error('Unknown transfer mode')
  const m = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'))
  if (m.format !== 1) throw new Error('Unsupported snapshot format')
  const paths = new Set(m.files.map((f) => f.path))
  if (paths.size !== m.files.length) throw new Error('Repeated evidence key')
  const members = new Set(m.tables.members.map((r) => r.uid))
  const emails = new Set()
  for (const row of m.tables.members) {
    const email = row.email?.trim().toLowerCase()
    if (!email || emails.has(email))
      throw new Error('Missing or duplicate member email')
    emails.add(email)
  }
  for (const row of m.tables.google_identities)
    if (!row.subject || !members.has(row.uid))
      throw new Error('Invalid Google identity')
  for (const row of m.tables.docs)
    if (row.updated_by != null && !members.has(row.updated_by))
      throw new Error('Unknown document author')
  for (const file of m.files) {
    if (
      !file.path ||
      file.path.startsWith('_provision/') ||
      file.path
        .split('/')
        .some((part) => !part || part === '.' || part === '..')
    )
      throw new Error('Unsupported evidence key')
    if (file.owner_uid != null && !members.has(file.owner_uid))
      throw new Error('Unknown evidence owner')
  }

  // 정산 팀원의 n과 p는 이름과 준비 업무다. 해당 행 자체만 제외하고
  // 그 안의 첨부와 기존 문서의 증빙 참조는 계속 검사한다.
  function checkRefs(value, eventMembers) {
    if (!value || typeof value !== 'object') return
    if (
      !eventMembers?.has(value) &&
      typeof value.p === 'string' &&
      ('n' in value || 't' in value) &&
      !paths.has(value.p)
    )
      throw new Error('Missing evidence reference')
    for (const child of Object.values(value)) checkRefs(child, eventMembers)
  }
  for (const row of m.tables.docs) {
    const eventMembers = row.collection === 'events' && Array.isArray(row.data.members)
      ? new Set(row.data.members) : undefined
    checkRefs(row.data, eventMembers)
  }
  const counts = {}
  for (const [table, { keys }] of Object.entries(tables)) {
    const list = m.tables[table],
      pk = new Set(list.map((r) => JSON.stringify(keys.map((k) => r[k]))))
    if (pk.size !== list.length)
      throw new Error('Repeated source key: ' + table)
    counts[table] = list.length
    if (table === 'docs') {
      const totals = { in: 0, out: 0, move: 0 }
      const byCollection = {},
        byStatus = {}
      for (const row of list) {
        byCollection[row.collection] = (byCollection[row.collection] || 0) + 1
        if (
          row.collection === 'ledger' &&
          Object.hasOwn(totals, row.data.dir)
        ) {
          const amount = Number(row.data.amt)
          const sum = totals[row.data.dir] + amount
          if (
            row.data.amt == null ||
            String(row.data.amt).trim() === '' ||
            !Number.isSafeInteger(amount) ||
            !Number.isSafeInteger(sum)
          )
            throw new Error('Invalid ledger amount')
          totals[row.data.dir] = sum
        }
        if (row.collection === 'events' || row.collection === 'docs') {
          const key = row.collection + '/' + (row.data.status || 'draft')
          byStatus[key] = (byStatus[key] || 0) + 1
        }
      }
      counts.byCollection = byCollection
      counts.byStatus = byStatus
      counts.ledgerWon = totals
    }
  }
  // Check all tables and file hashes before the first target write.
  if (mode !== 'verify') for (const f of m.files) await snapshotBytes(dir, f)
  if (mode === 'preview') return { ...counts, evidence: m.files.length }
  for (const [table, { columns, keys }] of Object.entries(tables)) {
    const list = m.tables[table]
    await transaction(async (db) => {
      for (const row of list) {
        const values = columns.map((c) => row[c])
        if (mode === 'apply')
          await db.query(
            'insert into ' +
              table +
              '(' +
              columns.join(',') +
              ') values(' +
              columns.map((_, i) => '$' + (i + 1)).join(',') +
              ') on conflict do nothing',
            values,
          )
        const result = await db.query(
          'select ' +
            fields(columns) +
            ' from ' +
            table +
            ' where ' +
            keys.map((c, i) => c + '=$' + (i + 1)).join(' and '),
          keys.map((k) => row[k]),
        )
        if (
          !isDeepStrictEqual(
            JSON.parse(JSON.stringify(result.rows[0] || null)),
            canonicalRow(Object.fromEntries(columns.map((c) => [c, row[c]]))),
          )
        )
          throw new Error('Row reconciliation failed: ' + table)
      }
      const n = Number(
        (await db.query('select count(*) from ' + table)).rows[0].count,
      )
      if (n !== list.length)
        throw new Error('Target contains additional rows: ' + table)
    })
  }
  const s3 = new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: !!process.env.S3_ENDPOINT,
  })
  for (const f of m.files) {
    const bytes = await snapshotBytes(dir, f)
    const params = { Bucket: process.env.EVIDENCE_BUCKET, Key: f.path }
    if (mode === 'apply') {
      try {
        await s3.send(
          new PutObjectCommand({
            ...params,
            Body: bytes,
            IfNoneMatch: '*',
            ContentType: f.content_type,
          }),
        )
      } catch (e) {
        if (e.$metadata?.httpStatusCode !== 412) throw e
      }
    }
    const object = await s3.send(new GetObjectCommand(params))
    if (hash(await object.Body.transformToByteArray()) !== f.sha256)
      throw new Error('S3 checksum mismatch')
    if (mode === 'apply')
      await pool.query(
        'insert into evidence values($1,$2,$3,$4) on conflict do nothing',
        [f.path, f.owner_uid, f.bytes, f.content_type],
      )
    const result = (
      await pool.query(
        'select owner_uid,bytes,content_type from evidence where path=$1',
        [f.path],
      )
    ).rows[0]
    if (
      !result ||
      result.owner_uid !== f.owner_uid ||
      Number(result.bytes) !== f.bytes ||
      result.content_type !== f.content_type
    )
      throw new Error('Evidence metadata mismatch')
  }
  if (
    mode !== 'preview' &&
    Number(
      (await pool.query('select count(*) from evidence')).rows[0].count,
    ) !== m.files.length
  )
    throw new Error('Additional target file metadata')
  if (mode !== 'preview') {
    for await (const page of paginateListObjectsV2(
      { client: s3 },
      { Bucket: process.env.EVIDENCE_BUCKET },
    )) {
      for (const object of page.Contents || [])
        if (!object.Key.startsWith('_provision/') && !paths.has(object.Key))
          throw new Error('Additional target object')
    }
  }
  return { ...counts, evidence: m.files.length }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [mode, dir] = process.argv.slice(2)
  if (!dir)
    throw new Error(
      'Usage: node server/transfer.ts export|preview|apply|verify <private-directory>',
    )
  try {
    if (mode === 'export') await extract(dir)
    else console.log(await transfer(dir, mode))
  } finally {
    await pool.end()
  }
}
