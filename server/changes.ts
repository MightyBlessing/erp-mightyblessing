import pg from 'pg'
import { identity } from './auth.ts'
export function registerChanges(app) {
  let connection
  const listeners = new Set()
  async function listen() {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
    client.on('notification', (msg) => {
      for (const res of listeners) res.write('data: ' + msg.payload + '\n\n')
    })
    client.on('error', () => {
      connection = undefined
      for (const res of listeners) res.end()
    })
    await client.connect()
    await client.query('listen erp_docs')
    return client
  }
  app.get('/api/changes', async (req, res) => {
    await (connection ||= listen().catch((err) => {
      connection = undefined
      throw err
    }))
    if (res.destroyed) return
    res
      .set({
        'Content-Type': 'text/event-stream',
        'X-Accel-Buffering': 'no',
        'Cache-Control': 'no-store',
      })
      .flushHeaders()
    listeners.add(res)
    res.write('event: ready\ndata: {}\n\n')
    const timer = setInterval(async () => {
      try {
        if (!(await identity(req))) return res.end()
        res.write(': keepalive\n\n')
      } catch {
        res.end()
      }
    }, 30000)
    res.on('close', () => {
      clearInterval(timer)
      listeners.delete(res)
    })
  })
  return async () => {
    for (const res of listeners) res.end()
    if (connection) await (await connection).end()
  }
}
