/**
 * Load one of this package's data files. The same call works in a browser, in a
 * worker, and in Node, where there is no server to fetch from.
 */
export async function loadData(url: URL): Promise<Uint8Array> {
  if (url.protocol === 'file:') {
    // Written so bundlers don't try to include Node's file system in a web build.
    const fs = 'node:fs/promises'
    const { readFile } = await import(/* @vite-ignore */ fs)
    return new Uint8Array(await readFile(url))
  }
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Couldn't load ${url.pathname}: ${res.status} ${res.statusText}`)
  return new Uint8Array(await res.arrayBuffer())
}
