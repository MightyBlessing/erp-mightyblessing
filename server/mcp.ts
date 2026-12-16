import { integrations } from './integrations.ts'
import { rpc, emailForToken } from './settlement-mcp.ts'
import { transaction } from './db.ts'
export function registerMcp(app) {
  app.post('/api/mcp', async (req, res) => {
    if (!integrations().mcp) return res.sendStatus(404)
    const token = /^Bearer (.+)$/i.exec(req.get('Authorization') || '')?.[1]
    const email = token && emailForToken(token)
    if (!email) return res.sendStatus(401)
    const result = await transaction(async (db) => {
      const who = (
        await db.query(
          'select uid,email,name from members where lower(email)=lower($1)',
          [email],
        )
      ).rows[0]
      if (!who) return null
      const store = {
        docs: async (collection) =>
          (
            await db.query('select id,data from docs where collection=$1', [
              collection,
            ])
          ).rows,
        getDoc: async (collection, id) =>
          (
            await db.query(
              'select id,data from docs where collection=$1 and id=$2 for update',
              [collection, id],
            )
          ).rows[0],
        putDoc: async (collection, id, data) => {
          await db.query(
            'update docs set data=$3,updated_by=$4,updated_at=now(),version=version+1 where collection=$1 and id=$2',
            [collection, id, data, who.uid],
          )
        },
      }
      const answers = []
      for (const message of Array.isArray(req.body) ? req.body : [req.body]) {
        if (!message || typeof message.method !== 'string')
          answers.push({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: 'Invalid request' },
          })
        else if (message.id != null)
          answers.push(await rpc(message, who, store))
      }
      return answers
    })
    if (!result) return res.sendStatus(401)
    if (!result.length) return res.status(202).end()
    res.json(Array.isArray(req.body) ? result : result[0])
  })
}
