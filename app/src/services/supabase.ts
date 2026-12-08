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
        /* 기본값인 pkce 는 링크를 '요청한 그 브라우저'에만 로그인된다.
           요청할 때 만든 비밀값이 그 브라우저에만 남기 때문이다.
           메일 앱이 다른 브라우저를 열면 그대로 실패한다.
           implicit 는 링크 안에 토큰이 들어 있어 어느 브라우저에서
           눌러도 들어온다. 옛 erp.html 이 같은 이유로 implicit 이고,
           두 쪽이 다르면 /old/ 에서 받은 링크를 / 에서 못 먹는다. */
        flowType: 'implicit',
        /* storageKey 는 건드리지 않는다. 이름을 바꾸면 이미 로그인한
           사람의 세션을 못 찾아 전원 다시 로그인하게 된다.
           기본 이름이라 / 와 /old/ 가 로그인을 같이 쓴다. */
      },
    })
  : null

/** sb가 없으면 호출한 쪽이 데모 모드로 빠지도록 던진다. */
export function requireSb(): SupabaseClient {
  if (!sb) throw new Error('슈파베이스 설정이 없습니다 (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)')
  return sb
}
