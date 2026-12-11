type PaymentOptions = {
  on: string
  bank: string
  memo?: string
  withheld?: boolean
}
export function serverPayment(
  collection: 'docs' | 'events',
  id: string,
  options: PaymentOptions,
) {
  const client = (
    globalThis as typeof globalThis & {
      erpClient?: {
        pay(
          c: string,
          id: string,
          o: PaymentOptions,
        ): Promise<{ ledger: boolean }>
      }
    }
  ).erpClient
  return import.meta.env.VITE_DEMO === '1'
    ? undefined
    : client?.pay(collection, id, options)
}
