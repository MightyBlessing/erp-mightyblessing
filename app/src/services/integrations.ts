import { useEffect, useState } from 'react'
import { isDemo } from './demo'

interface Integrations {
  notifications: boolean
  receipts: boolean
  digest: boolean
  reminders: boolean
  mcp: boolean
}

const disabled: Integrations = {
  notifications: false, receipts: false, digest: false, reminders: false, mcp: false,
}

let cached: Promise<Integrations> | undefined
let expires = 0
export function readIntegrations(): Promise<Integrations> {
  if (isDemo) return Promise.resolve(disabled)
  if (!cached || Date.now() >= expires) {
    expires = Date.now() + 60_000
    cached = fetch('/api/integrations')
      .then(async r => {
        if (!r.ok) throw Error('연동 설정을 불러오지 못했습니다.')
        return r.json()
      })
      .catch(error => {
        cached = undefined
        throw error
      })
  }
  return cached
}

export function useIntegrations() {
  const [flags, setFlags] = useState<Integrations | null>()
  useEffect(() => {
    let active = true
    void readIntegrations().then(
      value => { if (active) setFlags(value) },
      () => { if (active) setFlags(null) },
    )
    return () => { active = false }
  }, [])
  return flags
}
