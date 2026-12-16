import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { integrations, validateIntegrations } from '../integrations.ts'

const email = { SMTP_URL: 'smtps://example.test', MAIL_FROM: 'erp@example.test' }
const google = { GOOGLE_CLIENT_ID: 'app', GOOGLE_CLIENT_SECRET: 'private-test-value' }
const hook = { SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/test' }
const bot = { SLACK_BOT_TOKEN: 'test-only', SLACK_SIGNING_SECRET: 'local' }
const schedule = { SLACK_SCHEDULE_ENABLED: 'true' }
const mcp = { MCP_TOKENS: 'sample1=user@example.test,sample2=other@example.test' }

for (const [name, config, ok] of [
  ['메일만', email, true], ['Google만', google, true],
  ['모든 연동', {...email,...google,...bot,...hook,...schedule,...mcp}, true],
  ['로그인 수단 없음', {}, false],
  ['Google 비밀값 누락', {...email, GOOGLE_CLIENT_ID:'app'}, false],
  ['메일 발신자 누락', {...google, SMTP_URL:'smtp://example.test'}, false],
  ['Slack 서명만 설정', {...google, SLACK_SIGNING_SECRET:'local'}, false],
  ['Slack 기본 웹후크 누락', {...email, SLACK_WEBHOOK_DOC:'test'}, false],
  ['발송 경로 없는 예약', {...email,...schedule}, false],
  ['MCP 중복 키', {...email,MCP_TOKENS:'sample=a@example.test,sample=b@example.test'}, false],
  ['증빙 자격 누락', {...google,AWS_SECRET_ACCESS_KEY:''}, false],
]) {
  test('운영 설정 검사 · ' + name, () => {
    const root = mkdtempSync(join(tmpdir(), 'erp-settings-'))
    try {
      mkdirSync(join(root,'control'))
      writeFileSync(join(root,'control/rds-ca.pem'),'local')
      const origin = 'https://erp.mightyblessing.com'
      const runtime = {
        APP_BASE_URL:origin, APP_ORIGIN:origin, AUTH_SECRET:'x'.repeat(32),
        AWS_REGION:'ap-northeast-2', EVIDENCE_BUCKET:'mb-erp-evidence-test',
        AWS_ACCESS_KEY_ID:'local', AWS_SECRET_ACCESS_KEY:'test', ...config,
      }
      for (const role of ['migrate','runtime']) {
        const values = {
          DATABASE_URL:'postgresql://mb_erp_' + role + ':local@db.ap-northeast-2.rds.amazonaws.com/mb_erp?sslmode=verify-full',
          NODE_EXTRA_CA_CERTS:'/run/erp-control/rds-ca.pem',
          ...(role === 'runtime' ? runtime : {}),
        }
        writeFileSync(join(root,role+'.env'), Object.entries(values).map(pair=>pair.join('=')).join('\n'), {mode:0o600})
      }
      const check = spawnSync('python3',['deploy/check-settings.py',root],{encoding:'utf8'})
      assert.equal(check.status, ok ? 0 : 1, check.stdout + check.stderr)
      assert.doesNotMatch(check.stdout, /private-test-value|sample=|smtp:\/\//)
      if (ok || !runtime.AWS_SECRET_ACCESS_KEY) validateIntegrations(runtime)
      else assert.throws(() => validateIntegrations(runtime))
    } finally {
      rmSync(root,{recursive:true,force:true})
    }
  })
}

test('예약은 직접 켰을 때만 가능한 발송 경로별로 동작한다', () => {
  assert.deepEqual(integrations({...bot,...hook}), {
    notifications:true, receipts:true, digest:false, reminders:false, mcp:false,
  })
  assert.equal(integrations({...hook,...schedule}).digest,true)
  assert.equal(integrations({...hook,...schedule}).reminders,false)
  assert.equal(integrations({...bot,...schedule}).digest,false)
  assert.equal(integrations({...bot,...schedule}).reminders,true)
})
