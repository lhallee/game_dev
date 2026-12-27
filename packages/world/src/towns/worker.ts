import { work } from './pool.ts'

/** The worker side of `townPool`. */
self.onmessage = (e: MessageEvent<Parameters<typeof work>[0]>) => {
  const post = (self as unknown as Worker).postMessage.bind(self) as (m: unknown, t?: Transferable[]) => void
  try {
    const { result, transfer } = work(e.data)
    post({ result }, transfer)
  } catch (err) {
    post({ error: String((err as Error)?.stack ?? err) })
  }
}
