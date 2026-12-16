import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto'
import { loginMethods } from './integrations.ts'
import nodemailer from 'nodemailer'
import * as oidc from 'openid-client'
import { pool, transaction } from './db.ts'

export const digest = (value) =>
  createHash('sha256').update(value).digest('hex')
const secret = () => {
  if ((process.env.AUTH_SECRET || '').length < 32)
    throw new Error('AUTH_SECRET requires 32 characters')
  return process.env.AUTH_SECRET
}
const mac = (value) =>
  createHmac('sha256', secret()).update(value).digest('hex')
const random = () => randomBytes(32).toString('base64url')
const origin = () => new URL(process.env.APP_ORIGIN).origin
const cookies = () => ({
  httpOnly: true,
  secure: origin().startsWith('https:'),
  sameSite: 'lax',
  path: '/',
})
export function cookie(req, key) {
  return (
    (req.headers.cookie || '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(key + '='))
      ?.slice(key.length + 1) || ''
  )
}
async function allowed(db, email) {
  return (
    email.endsWith('@mightyblessing.com') ||
    (
      await db.query('select 1 from allowed_emails where lower(email)=$1', [
        email,
      ])
    ).rowCount > 0
  )
}
async function newSession(db, email, name) {
  if (!(await allowed(db, email)))
    throw Object.assign(new Error('허용되지 않은 계정'), { status: 403 })
  const user = (
    await db.query(
      'insert into members(email,name) values($1,$2) on conflict(lower(email)) do update set email=excluded.email returning uid as id,email',
      [email, name || email.split('@')[0]],
    )
  ).rows[0]
  const token = random()
  await db.query("insert into sessions values($1,$2,now()+interval '7 days')", [
    digest(token),
    user.id,
  ])
  return { user, token }
}
export async function identity(req) {
  const token = cookie(req, 'erp_session')
  if (!token) return null
  return (
    (
      await pool.query(
        'select m.* from sessions s join members m using(uid) where s.digest=$1 and s.expires>now()',
        [digest(token)],
      )
    ).rows[0] || null
  )
}
export function registerAuth(app, getProvider?) {
  const methods = () => {
    const flags = loginMethods()
    if (getProvider) flags.google = true
    return flags
  }
  app.get('/api/auth/methods', (_req, res) => res.json(methods()))
  app.use(['/api/auth/email', '/api/auth/verify'], (_req, res, next) =>
    methods().email ? next() : res.sendStatus(404))
  app.use('/api/auth/google', (_req, res, next) =>
    methods().google ? next() : res.sendStatus(404))
  app.get('/api/session', async (req, res) => {
    const m = await identity(req)
    res.json(m ? { user: { id: m.uid, email: m.email } } : null)
  })
  app.post('/api/logout', async (req, res) => {
    await pool.query('delete from sessions where digest=$1', [
      digest(cookie(req, 'erp_session')),
    ])
    res.clearCookie('erp_session', cookies()).sendStatus(204)
  })
  app.post('/api/auth/email', async (req, res) => {
    const email = String(req.body.email || '')
      .trim()
      .toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
      return res.sendStatus(400)
    if (!(await allowed(pool, email))) return res.sendStatus(202)
    const code = String(randomInt(100000, 1000000)),
      link = random()
    const row = await pool.query(
      "insert into login_challenges(email,digest,link_digest,expires) values($1,$2,$3,now()+interval '10 minutes') on conflict(email) do update set digest=excluded.digest,link_digest=excluded.link_digest,expires=excluded.expires,attempts=0,sent_at=now() where login_challenges.sent_at<now()-interval '1 minute' returning email",
      [email, mac(email + code), digest(link)],
    )
    if (row.rowCount) {
      await nodemailer
        .createTransport(process.env.SMTP_URL)
        .sendMail({
          from: process.env.MAIL_FROM,
          to: email,
          subject: 'ERP 로그인',
          text:
            '인증 코드 ' +
            code +
            '\n' +
            origin() +
            '/login#email_token=' +
            link,
        })
    }
    res.sendStatus(202)
  })
  app.post('/api/auth/verify', async (req, res) => {
    const email = String(req.body.email || '')
      .toLowerCase()
      .trim()
    const link = String(req.body.link || '')
    const session = await transaction(async (db) => {
      const row = (
        await db.query(
          'select * from login_challenges where ' +
            (link ? 'link_digest' : 'email') +
            '=$1 and expires>now() and attempts<5 for update',
          [link ? digest(link) : email],
        )
      ).rows[0]
      if (!row) return null
      if (!link && mac(email + String(req.body.code)) !== row.digest) {
        await db.query(
          'update login_challenges set attempts=attempts+1 where email=$1',
          [email],
        )
        return null
      }
      await db.query('delete from login_challenges where email=$1', [row.email])
      return newSession(db, row.email)
    })
    if (!session) return res.sendStatus(401)
    res
      .cookie('erp_session', session.token, { ...cookies(), maxAge: 604800000 })
      .json({ user: session.user })
  })
  let config
  const provider =
    getProvider ||
    (() =>
      (config ||= oidc
        .discovery(
          new URL('https://accounts.google.com'),
          process.env.GOOGLE_CLIENT_ID,
          process.env.GOOGLE_CLIENT_SECRET,
        )
        .catch((e) => {
          config = undefined
          throw e
        })))
  const callback = () => origin() + '/api/auth/google/callback'
  app.get('/api/auth/google', async (req, res) => {
    const verifier = oidc.randomPKCECodeVerifier(),
      state = random()
    const data = Buffer.from(
      JSON.stringify({ verifier, state, expires: Date.now() + 600000 }),
    ).toString('base64url')
    res.cookie('erp_oauth', data + '.' + mac(data), {
      ...cookies(),
      maxAge: 600000,
    })
    res.redirect(
      oidc.buildAuthorizationUrl(await provider(), {
        redirect_uri: callback(),
        scope: 'openid email profile',
        state,
        code_challenge_method: 'S256',
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      }).href,
    )
  })
  app.get('/api/auth/google/callback', async (req, res) => {
    const [data, sig] = cookie(req, 'erp_oauth').split('.')
    if (!data || sig !== mac(data)) return res.sendStatus(401)
    const params = JSON.parse(Buffer.from(data, 'base64url').toString())
    if (params.expires < Date.now()) return res.sendStatus(401)
    const tokens = await oidc.authorizationCodeGrant(
      await provider(),
      new URL(req.originalUrl, origin()),
      {
        expectedState: params.state,
        pkceCodeVerifier: params.verifier,
        idTokenExpected: true,
      },
    )
    const claims = tokens.claims()
    if (claims?.email_verified !== true || typeof claims.email !== 'string')
      return res.sendStatus(403)
    const s = await transaction(async (db) => {
      const email = claims.email.toLowerCase()
      const session = await newSession(db, email, claims.name)
      await db.query(
        'insert into google_identities(subject,uid) values($1,$2) on conflict do nothing',
        [claims.sub, session.user.id],
      )
      const linked = (
        await db.query('select uid from google_identities where subject=$1', [
          claims.sub,
        ])
      ).rows[0]
      if (linked.uid !== session.user.id)
        throw Object.assign(new Error('연결된 Google 계정을 확인해 주세요'), {
          status: 403,
        })
      return session
    })
    res
      .clearCookie('erp_oauth', cookies())
      .cookie('erp_session', s.token, { ...cookies(), maxAge: 604800000 })
      .redirect('/')
  })
}
