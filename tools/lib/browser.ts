import { existsSync } from 'node:fs'
import { type Browser, chromium, type Page } from 'playwright-core'
import { showFrame } from './capture.ts'

/**
 * Start Chromium with WebGPU. Uses a real GPU when one is available and asked
 * for (GF_GPU=1), and a software device otherwise, so results are the same in
 * CI, in cloud sessions, and on laptops.
 */
export async function launchBrowser(): Promise<Browser> {
  const software = process.env.GF_GPU !== '1'
  // All four software flags are needed. If ANGLE and WebGPU don't both draw with
  // Chromium's own SwiftShader, the first frame presented to a canvas takes the
  // whole GPU process down with it.
  const args = [
    '--enable-unsafe-webgpu',
    '--mute-audio',
    ...(software
      ? ['--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader']
      : ['--enable-features=Vulkan']),
  ]
  const candidates = [process.env.GF_CHROMIUM, '/opt/pw-browsers/chromium'].filter((p): p is string => !!p && existsSync(p))
  const attempts = [...candidates.map((executablePath) => ({ executablePath, args })), { channel: 'chrome', args }, { args }]
  let last: unknown
  for (const a of attempts) {
    try {
      return await chromium.launch(a)
    } catch (err) {
      last = err
    }
  }
  throw new Error(
    `Couldn't start Chromium. Install Chrome, or run "pnpm exec playwright-core install chromium".\n${(last as Error).message}`,
  )
}

/** Open a page and pass on what it says in the console. Its `__gfShow(frames)` draws a frame for a screenshot. */
export async function openPage(
  browser: Browser,
  url: string,
  width: number,
  height: number,
  log: (line: string) => void = () => {},
): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const seen = new Set<string>()
  const once = (line: string) => {
    const short = line.length > 1500 ? `${line.slice(0, 1500)}...` : line
    if (!seen.has(short)) log(short)
    seen.add(short)
  }
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') once(`${m.type()}: ${m.text()}`)
  })
  page.on('pageerror', (e) => once(`error: ${e.stack ?? e.message}`))
  await page.goto(url, { waitUntil: 'load', timeout: 60_000 })
  await page.evaluate(`window.__gfShow = ${showFrame}`)
  return page
}
