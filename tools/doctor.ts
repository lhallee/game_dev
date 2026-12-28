/** Check that this machine can build, render, and test games, and say how to fix what's missing. */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { launchBrowser } from './lib/browser.ts'
import { listGames, main, root } from './lib/games.ts'

type Result = { ok: boolean | 'warn'; label: string; detail?: string; fix?: string }
const results: Result[] = []
const report = (r: Result) => {
  results.push(r)
  const mark = r.ok === true ? 'ok  ' : r.ok === 'warn' ? 'warn' : 'FAIL'
  console.log(`${mark}  ${r.label}${r.detail ? `: ${r.detail}` : ''}`)
  if (r.ok !== true && r.fix) console.log(`      ${r.fix}`)
}

/** Hosts the factory can use, and what stops working without each. */
const hosts: [url: string, needed: boolean, why: string][] = [
  ['https://registry.npmjs.org/three', true, 'installing packages'],
  ['https://elevation-tiles-prod.s3.amazonaws.com/terrarium/0/0/0.png', true, 'real-world elevation'],
  ['https://esa-worldcover.s3.eu-central-1.amazonaws.com/readme.html', false, 'baking real land cover'],
  ['https://naturalearth.s3.amazonaws.com/10m_cultural/ne_10m_populated_places_simple.zip', false, 'rebuilding the place-name index'],
  ['https://api.polyhaven.com/types', false, 'free CC0 textures, models, and HDRIs from Poly Haven'],
  ['https://ambientcg.com/api/v2/full_json?limit=1', false, 'free CC0 materials from ambientCG'],
]

main(async () => {
  const [major, minor] = process.versions.node.split('.').map(Number)
  report({
    ok: major > 22 || (major === 22 && minor >= 18),
    label: 'Node',
    detail: process.versions.node,
    fix: 'The tools run TypeScript directly, which needs Node 22.18 or newer.',
  })
  let pnpm = ''
  try {
    pnpm = execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim()
  } catch {}
  report({ ok: Number(pnpm.split('.')[0]) >= 10, label: 'pnpm', detail: pnpm || 'not found', fix: 'Run: corepack enable' })
  report({ ok: existsSync(join(root, 'node_modules/three')), label: 'Packages installed', fix: 'Run: pnpm install' })
  report({
    ok: true,
    label: 'Games',
    detail:
      listGames()
        .map((g) => g.slug)
        .join(', ') || 'none yet',
  })

  let browser: Awaited<ReturnType<typeof launchBrowser>> | undefined
  try {
    browser = await launchBrowser()
    const page = await browser.newPage()
    // WebGPU needs a secure page, and localhost-like URLs count.
    await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
    await page.goto('https://localhost/')
    const { info, drew } = await page.evaluate(async () => {
      const { gpu } = navigator as any
      const a = await gpu?.requestAdapter()
      if (!a) return { info: null, drew: false }
      const info = `${a.info?.vendor || 'unknown vendor'} ${a.info?.architecture || a.info?.description || ''}`.trim()
      // A driver can promise everything and still crash on the first picture that reaches the page.
      const device = await a.requestDevice()
      let lost = false
      device.lost.then(() => (lost = true))
      const canvas = document.body.appendChild(document.createElement('canvas'))
      const context = canvas.getContext('webgpu') as any
      context.configure({ device, format: gpu.getPreferredCanvasFormat() })
      for (let i = 0; i < 3; i++) {
        const commands = device.createCommandEncoder()
        const view = context.getCurrentTexture().createView()
        commands.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0.5, 1, 1] }] }).end()
        device.queue.submit([commands.finish()])
        await new Promise((next) => requestAnimationFrame(next))
      }
      await new Promise((next) => setTimeout(next, 300))
      return { info, drew: !lost }
    })
    report({
      ok: !!info && drew,
      label: 'WebGPU in Chromium',
      detail: info ? (drew ? info : `${info}, but it crashes when it draws`) : 'no adapter',
      fix: 'Update Chrome, or unset GF_GPU to use the software device.',
    })
  } catch (err) {
    report({
      ok: false,
      label: 'Chromium',
      detail: (err as Error).message.split('\n')[0],
      fix: 'Install Chrome, or run: pnpm exec playwright-core install chromium',
    })
  } finally {
    await browser?.close()
  }

  await Promise.all(
    hosts.map(async ([url, needed, why]) => {
      const host = new URL(url).host
      let status = ''
      try {
        const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(8000) })
        status = r.ok || r.status === 405 ? '' : `HTTP ${r.status}`
      } catch (err) {
        status = (err as Error).name === 'TimeoutError' ? 'timed out' : 'not reachable'
      }
      report({
        ok: status === '' ? true : needed ? false : 'warn',
        label: host,
        detail: status || 'reachable',
        fix: `Used for ${why}. In a cloud session, add the host to the environment's allowed hosts.`,
      })
    }),
  )
  const bad = results.filter((r) => r.ok === false).length
  console.log(bad ? `\n${bad} problems to fix.` : '\nReady to make games.')
  return bad ? 1 : 0
})
