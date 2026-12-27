import { type Request, work } from './pool.ts'

/** The worker side of `landPool`. */
self.onmessage = (e: MessageEvent<{ id: number; request: Request }>) => {
  const { id, request } = e.data
  try {
    const { result, transfer } = work(request)
    ;(self as unknown as Worker).postMessage({ id, result }, transfer)
  } catch (err) {
    ;(self as unknown as Worker).postMessage({ id, error: String((err as Error)?.stack ?? err) })
  }
}
