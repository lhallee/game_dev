import { UserError } from './games.ts'

// Poly Haven asks API users to identify the tool making requests.
const headers = { 'User-Agent': 'game-factory-assets/1.0' }

/**
 * Fetch a file for a command-line tool. Libraries often send downloads on to
 * another host. Redirects are followed one by one, so the message can name the
 * host that is out of reach instead of the one that was asked.
 */
export async function get(url: string): Promise<Response> {
  let at = url
  for (let hop = 0; hop < 8; hop++) {
    const { host } = new URL(at)
    const advice = "In a cloud session, add it to the environment's allowed hosts."
    let r: Response
    try {
      r = await fetch(at, { headers, redirect: 'manual', signal: AbortSignal.timeout(60_000) })
    } catch (err) {
      throw new UserError(`Couldn't reach ${host} (${(err as Error).message}). ${advice}`)
    }
    const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null
    if (next) {
      at = new URL(next, at).href
      continue
    }
    if (r.status === 403) throw new UserError(`${host} refused the request. ${advice}`)
    if (!r.ok) throw new UserError(`${at} answered ${r.status}`)
    return r
  }
  throw new UserError(`${url} keeps sending requests on to somewhere else. Open it in a browser to see why.`)
}

export const json = async (url: string) => (await get(url)).json() as Promise<any>
export const bytes = async (url: string) => new Uint8Array(await (await get(url)).arrayBuffer())
