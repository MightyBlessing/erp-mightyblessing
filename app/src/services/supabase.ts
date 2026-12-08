import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/* 열쇠는 코드에 박지 않는다. 저장소가 공개라서다.
   개발할 때는 app/.env.local, 버셀에서는 환경변수로 넣는다.
   여기 쓰는 건 publishable(anon) 키뿐이고, 행 단위 권한(RLS)이
   DB 쪽에서 막아준다. service_role 키는 절대 들어오면 안 된다. */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && anonKey)

export const sb: SupabaseClient | null = isConfigured
  ? createClient(url!, anonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // 매직링크로 돌아왔을 때 주소의 토큰을 알아서 먹고 지운다.
        detectSessionInUrl: true,
      },
    })
  : null

/** sb가 없으면 호출한 쪽이 데모 모드로 빠지도록 던진다. */
export function requireSb(): SupabaseClient {
  if (!sb) throw new Error('슈파베이스 설정이 없습니다 (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)')
  return sb
}
