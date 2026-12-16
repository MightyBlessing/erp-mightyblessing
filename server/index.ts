import { integrations, validateIntegrations } from './integrations.ts'
import { existsSync } from 'node:fs'
import { writeFile, unlink } from 'node:fs/promises'
import { registerChanges } from './changes.ts'
import { change, pay, receipt, requireValue } from './documents.ts'
import { slackEvents, slackNotifications, tick } from './jobs.ts'
import express from 'express'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { pool, migrate, transaction } from './db.ts'
import { identity, registerAuth } from './auth.ts'
import { registerFiles } from './files.ts'
import { registerMcp } from './mcp.ts'

const paused = () => existsSync('/run/erp-control/paused')
export function createApp(options = {}) {
  const app = express()
  app.disable('x-powered-by')
  let pending = 0
  app.use((req, res, next) => {
    if (req.path === '/api/health') return next()
    if (
      paused() &&
      !(
        req.method === 'GET' &&
        ['/', '/erp-client.js'].includes(
          req.path,
        )
      )
    )
      return res.set('Retry-After', '10').sendStatus(503)
    if (req.path !== '/api/changes') {
      pending++
      res.once('close', () => {
        // A disconnected client may still have work in a transaction.
        if (res.writableFinished) pending--
        else setTimeout(() => pending--, 60000).unref()
      })
    }
    next()
  })
  slackEvents(app)
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.headers.origin &&
      req.headers.origin !== process.env.APP_ORIGIN
    )
      return res.sendStatus(403)
    if (req.method === 'POST' && !req.is('application/json'))
      return res.sendStatus(415)
    next()
  })
  const json = express.json({ limit: '8mb' })
  app.use((req, res, next) =>
    req.path.startsWith('/api/evidence/') ? next() : json(req, res, next),
  )
  app.get('/api/health', async (req, res) => {
    await pool
      .query('select version from schema_versions where version=2')
      .then((r) => {
        if (!r.rowCount) throw new Error('missing schema')
      })
    res.json({
      status: 'ok',
      pending,
      paused: paused(),
      release: process.env.RELEASE_SHA || 'local',
    })
  })
  registerAuth(app, options.googleProvider)
  registerMcp(app)
  app.use('/api', async (req, res, next) => {
    req.member = await identity(req)
    if (!req.member) return res.sendStatus(401)
    next()
  })
  app.get('/api/integrations', (_req, res) => res.json(integrations()))
  slackNotifications(app)
  app.locals.closeChanges = registerChanges(app)
  registerFiles(app)
  app.get('/api/members', async (req, res) =>
    res.json(
      (await pool.query('select uid,email,name,role,created_at from members'))
        .rows,
    ),
  )
  app.get('/api/allowed_emails', async (req, res) => {
    if (req.member.role !== 'admin') return res.sendStatus(403)
    res.json((await pool.query('select * from allowed_emails')).rows)
  })
  app.get('/api/docs/:collection', async (req, res) => {
    const result = await pool.query(
      "select id,case when collection='config' and id='slack' then data-'hook'-'hook2'-'hook3' else data end as data,version from docs where collection=$1 and ($2::text is null or id=$2) order by id",
      [req.params.collection, req.query.id ?? null],
    )
    res.json(result.rows)
  })
  app.put('/api/docs/:collection/:id', change)
  app.delete('/api/docs/:collection/:id', change)
  app.put('/api/receipts/:id/:rid', receipt)
  app.delete('/api/receipts/:id/:rid', receipt)
  app.post('/api/pay/:collection/:id', pay)
  app.patch('/api/members', async (req, res) => {
    requireValue(req.member.role === 'admin')
    const { uid, name, role } = req.body
    requireValue(
      (name && typeof name === 'string') || ['member', 'admin'].includes(role),
      400,
    )
    requireValue(uid !== req.member.uid || role !== 'member')
    if (name)
      await pool.query('update members set name=$2 where uid=$1', [uid, name])
    else
      await pool.query('update members set role=$2 where uid=$1', [uid, role])
    res.sendStatus(204)
  })
  for (const method of ['put', 'delete'])
    app[method]('/api/allowed_emails', async (req, res) => {
      requireValue(req.member.role === 'admin')
      const email = String(req.body.email || '')
        .toLowerCase()
        .trim()
      requireValue(/^[^@\s]+@[^@\s]+$/.test(email), 400)
      if (method === 'put')
        await pool.query(
          'insert into allowed_emails(email,note) values($1,$2) on conflict(email) do update set note=excluded.note',
          [email, req.body.note || ''],
        )
      else
        await pool.query('delete from allowed_emails where email=$1', [email])
      res.sendStatus(204)
    })
  app.use('/api', (req, res) => res.sendStatus(404))
  const dist = resolve(process.env.DIST_DIR || 'app/dist')
  app.get(/^\/old(?:\/.*)?$/, (_req, res) => res.redirect(302, '/'))
  app.use(express.static(dist))
  app.get('/{*path}', (req, res) => res.sendFile(resolve(dist, 'index.html')))
  app.use((err, req, res, next) => {
    console.error('ERP request failed', req.method, err.code || err.name)
    res.status(err.status || 500).json({ error: '요청을 처리하지 못했습니다' })
  })
  return app
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required')
  if (process.argv[2] !== 'migrate') validateIntegrations()
  if (process.argv[2] === 'migrate') {
    await migrate()
    await pool.end()
  } else if (process.argv[2] === 'worker') {
    for (;;) {
      try {
        await writeFile('/tmp/erp-worker-busy', '1')
        try {
          if (paused()) await pool.query('select 1')
          else await tick()
        } finally {
          await unlink('/tmp/erp-worker-busy')
        }
        await writeFile('/tmp/erp-worker-heartbeat', String(Date.now()))
      } catch (error) {
        console.error('ERP worker', error.name)
      }
      await new Promise((resolve) => setTimeout(resolve, 5000))
    }
  } else {
    createApp().listen(Number(process.env.PORT || 8080), '0.0.0.0')
  }
}
