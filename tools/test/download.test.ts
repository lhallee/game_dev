import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { bytes, get } from '../lib/download.ts'

const server = createServer((q, r) => {
  const to = (location: string) => r.writeHead(302, { location }).end()
  if (q.url === '/file') r.end('rock')
  else if (q.url === '/moved') to('/file')
  else if (q.url === '/round') to('/round')
  // Port 1 is never open.
  else if (q.url === '/away') to('http://127.0.0.1:1/file')
  else r.writeHead(q.url === '/no' ? 403 : 404).end()
})
let at = ''
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => server.close())

test('follows a library that sends the download on', async () => {
  expect(new TextDecoder().decode(await bytes(`${at}/moved`))).toBe('rock')
})

test('names the host that is out of reach, not the one that was asked', async () => {
  await expect(get(`${at}/away`)).rejects.toThrow("Couldn't reach 127.0.0.1:1 ")
  await expect(get(`${at}/no`)).rejects.toThrow('refused the request')
  await expect(get(`${at}/gone`)).rejects.toThrow('answered 404')
  await expect(get(`${at}/round`)).rejects.toThrow('keeps sending requests on')
})
