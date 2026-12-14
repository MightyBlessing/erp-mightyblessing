/* 정산을 올리면 결재 기록에 그 줄이 남는가.

   「1. 정산 상신 — 정산안을 ERP에 등록하고 승인 요청」 — 2026-12-13
   회의 4-1. 옛 앱은 이 줄을 남겼는데 지금 앱은 상태만 바꾸고 있었다.
   그래서 기록이 회계 승인부터 시작했고, 누가 언제 올렸는지는
   어디에도 없었다.

   자료는 전부 지어낸 것이다 — 저장소가 공개다. */

import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { MbEvent } from '../../types/db'

const puts: { col: string; id: string; body: Record<string, unknown> }[] = []
const patches: { col: string; id: string; body: Record<string, unknown> }[] = []
let nth = 0

vi.mock('../../services/docs', () => ({
  put: (col: string, id: string, body: Record<string, unknown>) => {
    puts.push({ col, id, body })
    return Promise.resolve()
  },
  patch: (col: string, id: string, body: Record<string, unknown>) => {
    patches.push({ col, id, body })
    return Promise.resolve()
  },
  /* 진짜 newId 는 부를 때마다 다른 값을 준다. 고정해 두면
     「여러 번 남겨도 안 지워진다」를 확인할 수가 없다. */
  newId: (p: string) => `${p}_test${++nth}`,
}))

const ev = { id: 'ev1', status: 'draft', members: [] } as unknown as MbEvent

beforeEach(() => {
  puts.length = 0
  patches.length = 0
})

describe('submitSettle', () => {
  it('올린 사람과 시각이 결재 기록에 남는다', async () => {
    const { submitSettle } = await import('./actions')
    await submitSettle(ev, 'u_yeonhun')

    const log = puts.find((p) => p.col === 'approvals')
    expect(log).toBeTruthy()
    expect(log!.body.kind).toBe('submit')
    expect(log!.body.uid).toBe('u_yeonhun')
    expect(String(log!.body.at)).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('상태도 같이 올라간다', async () => {
    const { submitSettle } = await import('./actions')
    await submitSettle(ev, 'u_yeonhun')

    const up = patches.find((p) => p.col === 'events')
    expect(up?.body.status).toBe('submitted')
  })

  /* 돌려보냈다가 다시 올리는 일은 흔하다. 그때마다 줄이 늘면
     기록을 읽는 사람이 몇 번 올렸는지부터 세야 한다. */
  it('다시 올려도 줄이 늘지 않고 같은 자리에 덮인다', async () => {
    const { submitSettle, approvalId } = await import('./actions')
    await submitSettle(ev, 'u_yeonhun')
    await submitSettle(ev, 'u_yeonhun')

    const logs = puts.filter((p) => p.col === 'approvals')
    expect(logs).toHaveLength(2)
    expect(logs[0].id).toBe(logs[1].id)
    expect(logs[0].id).toBe(approvalId('ev1', 'submit', 'u_yeonhun'))
  })

  /* 누가 올렸는지 모르면 이름 없는 줄을 남기느니 안 남기는 게 낫다. */
  it('올린 사람을 모르면 기록을 남기지 않되 상신은 된다', async () => {
    const { submitSettle } = await import('./actions')
    await submitSettle(ev)

    expect(puts.filter((p) => p.col === 'approvals')).toHaveLength(0)
    expect(patches.find((p) => p.col === 'events')?.body.status).toBe(
      'submitted',
    )
  })
})

describe('progress 는 submit 을 세지 않는다', () => {
  it('상신 기록이 있어도 회계·팀원·대표 셈은 그대로다', async () => {
    const { progress } = await import('./progress')
    const p = progress(ev, {
      roles: { u_acc: 'accounting', u_ceo: 'ceo' },
      approvals: [
        { eventId: 'ev1', kind: 'submit', uid: 'u_yeonhun', at: '2026-12-14' },
      ],
      confirmUids: ['u_a', 'u_b'],
    })

    expect(p.accDone).toBe(false)
    expect(p.okConf).toHaveLength(0)
    expect(p.ceoDone).toBe(false)
  })
})

describe('addNote', () => {
  it('누가 언제 무슨 말을 했는지 남는다', async () => {
    const { addNote } = await import('./actions')
    await addNote('ev1', 'u_a', '  제 금액이 10만 원으로 되어 있는데요  ')

    const log = puts.find((p) => p.col === 'approvals')
    expect(log!.body.kind).toBe('note')
    expect(log!.body.uid).toBe('u_a')
    expect(log!.body.note).toBe('제 금액이 10만 원으로 되어 있는데요')
  })

  /* 나중 말이 앞의 말을 지우면 오간 이야기가 사라진다. */
  it('한 사람이 여러 번 남겨도 앞의 말이 안 지워진다', async () => {
    const { addNote } = await import('./actions')
    await addNote('ev1', 'u_a', '첫 번째')
    await addNote('ev1', 'u_a', '두 번째')

    const logs = puts.filter((p) => p.col === 'approvals')
    expect(logs).toHaveLength(2)
    expect(logs[0].id).not.toBe(logs[1].id)
  })

  it('빈 의견은 받지 않는다', async () => {
    const { addNote } = await import('./actions')
    await expect(addNote('ev1', 'u_a', '   ')).rejects.toThrow()
    expect(puts.filter((p) => p.col === 'approvals')).toHaveLength(0)
  })

  it('의견은 결재 조건을 움직이지 않는다', async () => {
    const { progress } = await import('./progress')
    const pr = progress(ev, {
      roles: { u_acc: 'accounting' },
      approvals: [
        { eventId: 'ev1', kind: 'note', uid: 'u_acc', at: '2026-12-14' },
      ],
      confirmUids: ['u_a'],
    })
    expect(pr.accDone).toBe(false)
    expect(pr.okConf).toHaveLength(0)
  })
})
