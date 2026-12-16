import { roundRecords } from '../app/src/features/settle/round.ts'
import { settleEditable } from '../app/src/features/settle/edit.ts'
import { evDiff, moneyHit } from '../app/src/features/settle/evdiff.ts'
import { METHODS } from '../app/src/features/docs/methods.ts'
import { isDeepStrictEqual as equal } from 'node:util'
import { createHash, randomUUID } from 'node:crypto'
import { transaction } from './db.ts'
import { compute, num, validDayRate } from '../app/src/features/settle/compute.ts'
import { docStatus, currentStep, nextDocNo } from '../app/src/features/docs/doc.ts'
export function requireValue(value, status = 403) {
  if (!value)
    throw Object.assign(new Error('요청을 처리할 수 없습니다'), { status })
}
const allowed = new Set([
  'docs',
  'profiles',
  'config',
  'events',
  'approvals',
  'ledger',
  'banks',
  'people',
  'budgets',
  'withholding',
  'notifs',
  'adv',
])
const iso = () => new Date().toISOString()
const different = (a, b) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (k) => !equal(a[k], b[k]),
  )
async function read(db, col, id) {
  return (
    await db.query(
      'select data,version from docs where collection=$1 and id=$2 for update',
      [col, id],
    )
  ).rows[0]
}
async function write(db, col, id, data, uid) {
  return (
    await db.query(
      'insert into docs(collection,id,data,updated_by) values($1,$2,$3,$4) on conflict(collection,id) do update set data=excluded.data,updated_by=excluded.updated_by,updated_at=now(),version=docs.version+1 returning version',
      [col, id, data, uid],
    )
  ).rows[0]
}
async function roles(db) {
  return (
    (
      await db.query(
        "select data from docs where collection='config' and id='roles'",
      )
    ).rows[0]?.data.map || {}
  )
}
async function approvals(db, id, ev, roleMap) {
  const history = (
    await db.query(
      "select data from docs where collection='approvals' and data->>'eventId'=$1",
      [id],
    )
  ).rows.map((r) => r.data)
  const records = roundRecords(ev.approvalRound, history)
  const accountants = Object.keys(roleMap).filter(
    (u) => roleMap[u] === 'accounting',
  )
  const has = (kind, uid) =>
    records.some((r) => r.kind === kind && r.uid === uid)
  const pids = (ev.members || []).map((m) => m.pid).filter(Boolean)
  const team = (
    await db.query(
      "select distinct m.uid from docs p join members m on m.uid::text=p.data->>'uid' where p.collection='people' and p.id=any($1::text[])",
      [pids],
    )
  ).rows.map((r) => r.uid).filter((u) => !['ceo', 'accounting'].includes(roleMap[u]))
  return {
    acct:
      accountants.length > 0 && accountants.every((u) => has('accounting', u)),
    team,
    confirmed:
      !team.length ||
      team.filter((u) => has('confirm', u)).length > team.length / 2,
    ceo: records.some((r) => r.kind === 'ceo' && roleMap[r.uid] === 'ceo'),
  }
}
function validateDoc(old, data, uid, admin, accountant) {
  const changed = old ? different(old, data) : []
  if (
    old &&
    changed.every((k) => ['pay', 'updatedAt'].includes(k)) &&
    changed.includes('pay')
  ) {
    requireValue(
      accountant &&
        docStatus(old) === 'approved' &&
        old.pay?.state !== 'paid' &&
        data.pay?.state !== 'paid',
    )
    return
  }
  if (old) requireValue(equal(old.pay, data.pay))
  else
    requireValue(
      !data.pay || ['pending', 'unpaid', undefined].includes(data.pay.state),
    )
  if (!old || docStatus(old) === 'draft') {
    requireValue(
      !old || old.drafter === uid || admin || (!old.drafter && old.fromSlack),
    )
    requireValue(
      data.drafter === uid || admin || (old && old.drafter === data.drafter),
    )
    requireValue(
      ['draft', 'submitted'].includes(data.status) &&
        (data.steps || []).every((s) => s.state === 'pending'),
    )
    return
  }
  const state = docStatus(old)
  if (
    old.drafter === uid &&
    changed.every((k) => ['status', 'updatedAt', 'steps'].includes(k))
  ) {
    if (
      data.status === 'canceled' &&
      ['submitted', 'progress', 'rejected'].includes(state)
    ) {
      requireValue(equal(old.steps, data.steps))
      return
    }
    if (data.status === 'draft' && ['rejected', 'canceled'].includes(state)) {
      requireValue(
        Array.isArray(data.steps) &&
          data.steps.length === (old.steps || []).length &&
          data.steps.every(
            (s, i) => s.uid === old.steps[i].uid && s.state === 'pending',
          ),
      )
      return
    }
  }
  const i = currentStep(old)
  requireValue(
    ['submitted', 'progress'].includes(docStatus(old)) &&
      i >= 0 &&
      old.steps[i].uid === uid,
  )
  const rejecting =
    data.status === 'rejected' && data.steps?.[i]?.state === 'rejected'
  requireValue(
    old.drafter === data.drafter && (old.status === data.status || rejecting),
  )
  requireValue(
    Array.isArray(data.steps) && data.steps.length === old.steps.length,
  )
  requireValue(
    data.steps.every((s, j) =>
      j === i
        ? s.uid === uid && ['pending', 'approved', 'rejected'].includes(s.state)
        : equal(s, old.steps[j]),
    ),
  )
}
async function assignNumber(db, old, data) {
  // 기존 번호는 재승인해도 유지한다. 번호가 없을 때만 최종 승인과 함께 발급한다.
  requireValue((data.no || '') === (old?.no || ''))
  if (old?.no || docStatus(data) !== 'approved') return
  await db.query('select pg_advisory_xact_lock(572002)')
  const { rows } = await db.query(
    "select data->>'type' as type, data->>'no' as no from docs where collection='docs' and data->>'no' <> ''",
  )
  const year = Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Seoul', year: 'numeric' }).format())
  data.no = nextDocNo(rows, String(data.type || ''), year)
}

function validateRates(event) {
  requireValue([event.rate, event.rate2, event.rate3].every(validDayRate), 400)
}

async function prepareEvent(db, id, old, data, uid, admin, accounting) {
  validateRates(data)
  requireValue(['draft', 'submitted', undefined].includes(data.status))
  requireValue(equal(old?.approvalRound, data.approvalRound), 409)
  requireValue(settleEditable(old || data, uid, { admin, acc: accounting }))
  if (old) requireValue(old.createdBy === data.createdBy)
  const submitted = old?.status === 'submitted'
  if (submitted) requireValue(data.status === 'submitted')
  const fields = submitted ? evDiff(old, data) : []
  // 편집자가 보낸 이력 대신 DB의 이전 값으로 기록한다.
  if (fields.length)
    data.log = [...(old.log || []), { at: iso(), by: uid, fields }]
  else if (old?.log) data.log = old.log
  else delete data.log
  if (data.status !== 'submitted' || (submitted && !moneyHit(fields))) return
  const at = iso()
  data.approvalRound = randomUUID()
  await write(db, 'approvals', [id, 'submit', uid].join('__'), {
    eventId: id, uid, kind: 'submit', round: data.approvalRound, at,
    note: submitted ? '금액 또는 팀원 변경으로 재검토' : '',
  }, uid)
}

export async function change(req, res) {
  const { collection, id } = req.params,
    member = req.member
  requireValue(allowed.has(collection), 404)
  const result = await transaction(async (db) => {
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [
      JSON.stringify([collection, id]),
    ])
    const row = await read(db, collection, id),
      old = row?.data,
      data = req.body?.data
    const roleMap = await roles(db),
      role = roleMap[member.uid],
      admin = member.role === 'admin',
      acct = admin || role === 'accounting'
    if (collection === 'config') requireValue(admin)
    if (collection === 'profiles') requireValue(id === member.uid)
    if (['ledger', 'banks'].includes(collection)) requireValue(acct)
    if (req.method === 'DELETE') {
      requireValue(String(row?.version) === String(req.body?.version), 409)
      requireValue(
        !['approvals'].includes(collection) &&
          (collection !== 'docs' ||
            (docStatus(old) === 'draft' &&
              (old.drafter === member.uid || admin))) &&
          (collection !== 'events' || (old.status === 'draft' && settleEditable(old, member.uid, admin))),
      )
      if (collection === 'events') {
        requireValue(
          !(
            await db.query(
              "select 1 from docs where collection='ledger' and data->>'ev'=$1 limit 1",
              [id],
            )
          ).rowCount,
          409,
        )
        await db.query(
          "delete from docs where collection='approvals' and data->>'eventId'=$1",
          [id],
        )
      }
      await db.query('delete from docs where collection=$1 and id=$2', [
        collection,
        id,
      ])
      return null
    }
    requireValue(data && typeof data === 'object' && !Array.isArray(data), 400)
    requireValue((row?.version ?? null) === (req.body.version ?? null), 409)
    if (collection === 'docs') {
      validateDoc(old, data, member.uid, admin, acct)
      await assignNumber(db, old, data)
    }
    if (collection === 'config' && id === 'slack') {
      delete data.hook
      delete data.hook2
      delete data.hook3
    }
    if (collection === 'events')
      await prepareEvent(db, id, old, data, member.uid, admin, role === 'accounting')
    if (collection === 'approvals') {
      const ev = (await read(db, 'events', data.eventId))?.data
      const key = [data.eventId, data.kind, member.uid].join('__')
      requireValue(data.uid === member.uid)
      const note = data.kind === 'note'
      if (note) {
        requireValue(
          !old && ['submitted', 'paid'].includes(ev?.status) &&
          id.startsWith(key + '__') && /^n[a-z0-9]+$/.test(id.slice(key.length + 2)) &&
          typeof data.note === 'string' && data.note.trim().length > 0,
        )
      } else {
        requireValue(ev?.status === 'submitted' && id === key)
      }
      const p = await approvals(db, data.eventId, ev, roleMap)
      if (!note) requireValue((data.round ?? null) === (ev.approvalRound ?? null), 409)
      if (data.kind === 'accounting') requireValue(role === 'accounting')
      else if (data.kind === 'confirm')
        requireValue(p.acct && p.team.includes(member.uid))
      else if (data.kind === 'ceo')
        requireValue(
          role === 'ceo' &&
            p.acct &&
            (p.confirmed || String(data.note || '').includes('사유:')),
        )
      else if (data.kind === 'reject') {
        requireValue(role === 'ceo' || acct)
        await write(
          db,
          'events',
          data.eventId,
          { ...ev, status: 'draft', updatedAt: iso() },
          member.uid,
        )
      } else requireValue(note)
      data.at = iso()
      data.round = ev.approvalRound
    }
    if (collection === 'ledger' && data.src) {
      await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [
        'ledger:' + data.src,
      ])
      const duplicate = await db.query(
        "select id from docs where collection='ledger' and data->>'src'=$1 and id<>$2",
        [data.src, id],
      )
      requireValue(!duplicate.rowCount, 409)
    }
    const saved = await write(db, collection, id, data, member.uid)
    return ['docs', 'events', 'approvals'].includes(collection) ? { ...saved, data } : saved
  })
  if (result) res.json(result)
  else res.sendStatus(204)
}
export async function pay(req, res) {
  const { collection, id } = req.params,
    { on, bank = '', memo = '', withheld = false } = req.body
  requireValue(
    ['docs', 'events'].includes(collection) && /^\d{4}-\d{2}-\d{2}$/.test(on),
    400,
  )
  const outcome = await transaction(async (db) => {
    const m = req.member,
      r = await roles(db)
    requireValue(m.role === 'admin' || r[m.uid] === 'accounting')
    const row = await read(db, collection, id)
    requireValue(row, 404)
    const d = row.data
    if (d.pay?.state === 'paid' || d.status === 'paid')
      return { ledger: !!d.payBank, repeated: true }
    if (bank) requireValue(await read(db, 'banks', bank), 400)
    let amount, party, item, biz, ev
    if (collection === 'docs') {
      requireValue(docStatus(d) === 'approved' && d.type === 'expense')
      amount = (d.items || []).reduce(
        (a, i) => a + num(i.qty) * num(i.price),
        0,
      )
      d.pay = {
        ...d.pay,
        state: 'paid',
        on,
        by: m.uid,
        at: iso(),
        memo,
        amount,
      }
      ev = d.eventId || ''
      party = d.payee || ''
      item = d.account || d.title || ''
      biz = ev ? '다. 예배운영' : '가. 운영비'
    } else {
      const p = await approvals(db, id, d, r)
      requireValue(d.status === 'submitted' && p.acct && p.ceo)
      validateRates(d)
      const c = compute(d)
      amount = c.payTotal - (withheld ? c.whTotal : 0)
      ev = id
      party = (d.members || []).length + '명'
      item = '사례비'
      biz = '다. 예배운영'
      d.status = 'paid'
      d.paidOn = on
      await write(
        db,
        'approvals',
        [id, 'paid', m.uid].join('__'),
        { eventId: id, kind: 'paid', uid: m.uid, note: '지급 완료', at: iso() },
        m.uid,
      )
    }
    d.payBank = bank
    d.updatedAt = iso()
    await write(db, collection, id, d, m.uid)
    if (bank) {
      const src = (collection === 'docs' ? 'doc:' : 'ev:') + id
      await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [
        'ledger:' + src,
      ])
      const present = (
        await db.query(
          "select id from docs where collection='ledger' and data->>'src'=$1",
          [src],
        )
      ).rows[0]
      await write(
        db,
        'ledger',
        present?.id || createHash('sha256').update(src).digest('hex'),
        {
          src,
          on,
          dir: 'out',
          amt: amount,
          bank,
          ev,
          biz,
          item,
          party,
          memo: d.subject || d.title || d.name,
          way: collection === 'docs' ? METHODS[d.method] || '' : '계좌이체',
          note: memo,
        },
        m.uid,
      )
    }
    return { ledger: !!bank }
  })
  res.json(outcome)
}

export async function receipt(req, res) {
  const { id, rid } = req.params
  const src = 'rev:' + id + ':' + rid
  await transaction(async (db) => {
    const row = await read(db, 'events', id)
    requireValue(row, 404)
    const ev = row.data,
      receipts = ev.rcvs || []
    const previous = receipts.find((r) => r.id === rid)
    const adding = req.method === 'PUT'
    const input = adding ? req.body : previous
    if (!input) return
    if (input.bank || previous?.bank) {
      const map = await roles(db)
      requireValue(
        req.member.role === 'admin' || map[req.member.uid] === 'accounting',
      )
    }
    await db.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [
      'ledger:' + src,
    ])
    if (adding) {
      const { on, amt, bank = '', memo = '' } = input
      requireValue(
        /^\d{4}-\d{2}-\d{2}$/.test(on) && Number.isFinite(amt) && amt > 0,
        400,
      )
      if (previous) {
        requireValue(
          previous.on === on &&
            previous.amt === amt &&
            previous.bank === bank &&
            previous.memo === memo,
          409,
        )
        return
      }
      if (bank) {
        requireValue(await read(db, 'banks', bank), 400)
        const existing = (
          await db.query(
            "select id from docs where collection='ledger' and data->>'src'=$1",
            [src],
          )
        ).rows[0]
        requireValue(!existing, 409)
        await write(
          db,
          'ledger',
          createHash('sha256').update(src).digest('hex'),
          {
            src,
            on,
            dir: 'in',
            amt,
            bank,
            ev: id,
            biz: '다. 예배운영',
            item: '행사 수입',
            party: (ev.name || '').slice(0, 40),
            memo: (ev.name || '행사') + ' 수입' + (memo ? ' · ' + memo : ''),
            way: '계좌이체',
          },
          req.member.uid,
        )
      }
      receipts.push({
        id: rid,
        on,
        amt,
        bank,
        memo,
        by: req.member.uid,
        at: iso(),
      })
    } else {
      ev.rcvs = receipts.filter((r) => r.id !== rid)
      await db.query(
        "delete from docs where collection='ledger' and data->>'src'=$1",
        [src],
      )
    }
    if (adding) ev.rcvs = receipts
    ev.updatedAt = iso()
    await write(db, 'events', id, ev, req.member.uid)
  })
  res.sendStatus(204)
}
