export interface Session {
  user: { id: string; email?: string }
}
type Result<T> = { data: T; error: null } | { data: null; error: Error }
type Row = Record<string, unknown> & {
  uid?: string
  id?: string
  collection?: string
  data?: object
}
interface Query extends PromiseLike<Result<Row[]>> {
  select(columns: string): Query
  upsert(row: object): Query
  delete(): Query
  eq(key: string, value: string): Query
  maybeSingle(): Promise<Result<Row | null>>
}
interface Client {
  version(col: string, id: string): string | undefined
  receipt(id: string, rid: string, row?: object): Promise<void>
  from(table: string): Query
  channel(name: string): {
    on(
      type: string,
      filter: object,
      listener: (event: { eventType: string; new: Row; old: Row }) => void,
    ): { subscribe(): void }
  }
  auth: {
    getSession(): Promise<{
      data: { session: Session | null }
      error: Error | null
    }>
    onAuthStateChange(fn: (event: string, session: Session | null) => void): {
      data: { subscription: { unsubscribe(): void } }
    }
    signOut(): Promise<unknown>
    signInWithOtp(args: object): Promise<Result<unknown>>
    verifyOtp(args: object): Promise<Result<unknown>>
    signInWithOAuth(args: object): Promise<Result<unknown>>
  }
  storage: {
    from(bucket: string): {
      upload(
        path: string,
        blob: Blob,
        options: object,
      ): Promise<Result<{ path: string }>>
      createSignedUrl(
        path: string,
        ttl: number,
      ): Promise<Result<{ signedUrl: string }>>
      remove(paths: string[]): Promise<Result<unknown>>
    }
  }
}
export const sb =
  (globalThis as typeof globalThis & { erpClient?: Client }).erpClient ?? null
export const isConfigured = Boolean(sb)
