// Expose only configured capabilities. Provider connectivity is tested separately.
export function loginMethods(env = process.env) {
  return {
    email: Boolean(env.SMTP_URL?.trim() && env.MAIL_FROM?.trim()),
    google: Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()),
  }
}

export function integrations(env = process.env) {
  const bot = Boolean(env.SLACK_BOT_TOKEN?.trim())
  const notifications = Boolean(env.SLACK_WEBHOOK_URL?.trim())
  const schedule = env.SLACK_SCHEDULE_ENABLED === 'true'
  return {
    notifications,
    receipts: bot && Boolean(env.SLACK_SIGNING_SECRET?.trim()),
    digest: schedule && notifications,
    reminders: schedule && bot,
    mcp: Boolean(env.MCP_TOKENS?.trim()),
  }
}

export function validateIntegrations(env = process.env) {
  const methods = loginMethods(env)
  if (!methods.email && !methods.google) throw Error('Configure email or Google login')
  if ((env.AUTH_SECRET?.trim().length || 0) < 32) throw Error('AUTH_SECRET requires 32 characters')
  for (const [key, partner] of [
    ['SMTP_URL', 'MAIL_FROM'],
    ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
  ]) {
    if (Boolean(env[key]?.trim()) !== Boolean(env[partner]?.trim()))
      throw Error('Configure both ' + key + ' and ' + partner)
  }
  if (methods.email && !/^smtps?:\/\/[^/\s]+/i.test(env.SMTP_URL))
    throw Error('Invalid SMTP_URL')
  const flags = integrations(env)
  if (env.SLACK_SIGNING_SECRET && !flags.receipts) throw Error('Missing SLACK_BOT_TOKEN')
  if ((env.SLACK_WEBHOOK_DOC || env.SLACK_WEBHOOK_MONEY) && !flags.notifications)
    throw Error('Missing SLACK_WEBHOOK_URL')
  if (!['true', 'false', ''].includes(env.SLACK_SCHEDULE_ENABLED ?? '') ||
      (env.SLACK_SCHEDULE_ENABLED === 'true' && !flags.digest && !flags.reminders))
    throw Error('Invalid SLACK_SCHEDULE_ENABLED configuration')
  if (flags.mcp) {
    const seen = new Set()
    for (const pair of env.MCP_TOKENS.split(',')) {
      const match = /^([^\s,=]+)=([^\s,=@]+@[^\s,=@]+)$/.exec(pair.trim())
      if (!match || seen.has(match[1])) throw Error('Invalid or repeated MCP_TOKENS entry')
      seen.add(match[1])
    }
  }
}
