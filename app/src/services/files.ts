/* ─── 증빙 보관함 ───
   파일 자체는 Supabase 보관함에 들어간다. 비공개 버킷이라 주소를
   알아도 로그인 없이는 못 열고, 열 때마다 10분짜리 서명 주소를
   그때그때 만들어 쓴다 (supabase/storage.sql).

   체험 모드에는 보관함이 없다. 브라우저 안에만 담아 둔다. */

import { sb } from './supabase'
import { isDemo } from './demo'
import type { EvFile } from '../features/docs/evidence'

const EV_BUCKET = 'evidence'

export interface FileBackend {
  put(docId: string, name: string, type: string, blob: Blob, by: string): Promise<EvFile>
  url(m: EvFile): Promise<string>
  del(m: EvFile): Promise<void>
}

function nowISO() {
  return new Date().toISOString()
}

function extOf(name: string): string {
  const e = (String(name).split('.').pop() ?? 'bin')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 5)
  return e || 'bin'
}

const demoBackend: FileBackend = {
  put(_docId, name, type, blob, by) {
    return new Promise((ok, no) => {
      const fr = new FileReader()
      fr.onerror = () => no(new Error('파일을 읽지 못했습니다'))
      fr.onload = () =>
        ok({ n: name, t: type, s: blob.size, u: String(fr.result), by, at: nowISO() })
      fr.readAsDataURL(blob)
    })
  },
  url: (m) => Promise.resolve(m.u ?? ''),
  del: () => Promise.resolve(),
}

export function fileBackend(): FileBackend {
  if (isDemo || !sb) return demoBackend
  const client = sb
  return {
    async put(docId, name, type, blob, by) {
      const path =
        docId +
        '/' +
        Date.now().toString(36) +
        Math.random().toString(36).slice(2, 8) +
        '.' +
        extOf(name)
      const { error } = await client.storage
        .from(EV_BUCKET)
        .upload(path, blob, { contentType: type, upsert: false })
      if (error) throw error
      return { p: path, n: name, t: type, s: blob.size, by, at: nowISO() }
    },
    async url(m) {
      if (!m.p) return m.u ?? ''
      const { data, error } = await client.storage
        .from(EV_BUCKET)
        .createSignedUrl(m.p, 600)
      if (error) throw error
      return data.signedUrl
    },
    async del(m) {
      if (!m.p) return
      await client.storage.from(EV_BUCKET).remove([m.p])
    },
  }
}
