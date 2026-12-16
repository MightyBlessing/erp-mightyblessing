import { integrations } from './integrations.ts'
import express from 'express'
import { pool } from './db.ts'
import {
  slash,
  slackSigned,
  receiptToExpense,
  digest,
  nag,
  dmByEmail,
  postSlack,
  slackChannels,
} from './slack.ts'
export function slackEvents(app) {
  app.post(
    '/api/slack/events',
    (_req, res, next) => integrations().receipts ? next() : res.sendStatus(404),
    express.text({ type: '*/*', limit: '512kb' }),
    async (req, res) => {
      const raw = req.body
      if (
        typeof raw !== 'string' ||
        !(await slackSigned(
          raw,
          req.get('x-slack-request-timestamp') || '',
          req.get('x-slack-signature') || '',
        ))
      )
        return res.sendStatus(401)
      if (req.is('application/x-www-form-urlencoded')) {
        const reply = await slash(raw)
        return res
          .type('json')
          .status(reply.status)
          .send(await reply.text())
      }
      const body = JSON.parse(raw)
      if (body.type === 'url_verification')
        return res.json({ challenge: body.challenge })
      const event = body.event
      if (
        body.event_id &&
        event?.type === 'message' &&
        !event.bot_id &&
        (!event.subtype || event.subtype === 'file_share') &&
        /^\s*\/?지출\s/.test(event.text || '')
      )
        await pool.query(
          "insert into slack_jobs(id,kind,payload) values($1,'receipt',$2) on conflict do nothing",
          [body.event_id, event],
        )
      res.sendStatus(200)
    },
  )
}
export function slackNotifications(app) {
  app.post('/api/slack', async (req, res) => {
    const flags = integrations()
    if (req.body.action === 'channels')
      return flags.receipts ? res.json(await slackChannels()) : res.sendStatus(404)
    if (!flags.notifications) return res.sendStatus(404)
    if (req.body.action !== 'notify' || !req.body.text)
      return res.sendStatus(400)
    const text = String(req.body.text).slice(0, 3500)
    if (req.body.to && (await dmByEmail(req.body.to, text)))
      return res.json({ ok: true })
    res.json(await postSlack(text, !!req.body.money || req.body.ch === 'money', req.body.ch === 'doc'))
  })
}
export async function tick(now = new Date()) {
  const flags = integrations()
  const enabled = []
  if (flags.receipts) enabled.push('receipt')
  if (flags.digest) enabled.push('digest')
  if (flags.reminders) enabled.push('nag')
  if (!enabled.length) return
  const kst = new Date(now.getTime() + 9 * 3600000),
    hour = kst.getUTCHours(),
    weekday = kst.getUTCDay()
  const slot = kst.toISOString().slice(0, 13)
  const kinds = []
  if (flags.digest && hour === 9) kinds.push('digest')
  if (flags.reminders && weekday >= 1 && weekday <= 5 && hour >= 9 && hour <= 19) kinds.push('nag')
  for (const kind of kinds)
    await pool.query(
      'insert into slack_jobs(id,kind) values($1,$2) on conflict do nothing',
      [kind + slot, kind],
    )
  const job = (
    await pool.query(
      "update slack_jobs set attempts=attempts+1,available_at=now()+interval '5 minutes' where id=(select id from slack_jobs where kind=any($1::text[]) and not done and attempts<5 and available_at<=now() order by available_at for update skip locked limit 1) returning *",
      [enabled],
    )
  ).rows[0]
  if (!job) return
  const result =
    job.kind === 'receipt'
      ? await receiptToExpense(job.payload, job.id)
      : job.kind === 'digest'
        ? await digest()
        : await nag()
  if (result?.ok === false) throw new Error('Slack dispatch failed')
  await pool.query('update slack_jobs set done=true where id=$1', [job.id])
}
