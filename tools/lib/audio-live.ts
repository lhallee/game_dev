/**
 * Record scenes through the real engine in Chromium, then measure and draw them.
 *
 *   node tools/lib/audio-live.ts                 every scene
 *   node tools/lib/audio-live.ts battle music    some of them
 *   node tools/lib/audio-live.ts music --wav     also write a WAV
 *
 * Pictures land in `.shots/audio/live-<scene>.png`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { loudness, punch, report } from '../../packages/audio/src/synth/analyze.ts'
import { drawSound, Picture, wav } from './audio-image.ts'
import { launchBrowser } from './browser.ts'
import { ensureServer } from './server.ts'

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: { wav: { type: 'boolean' }, seconds: { type: 'string', default: '1' } },
})
const root = resolve(import.meta.dirname, '../..')
const out = join(root, '.shots/audio')
mkdirSync(out, { recursive: true })

const server = await ensureServer(join(root, 'apps/gallery'))
const browser = await launchBrowser()
let bad = 0
try {
  const page = await browser.newPage()
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return
    if (m.type() === 'error') bad++
    console.log(`  ${m.type()}: ${m.text()}`)
  })
  page.on('pageerror', (e) => {
    bad++
    console.log(`  error: ${e.message}`)
  })
  await page.goto(server.url)
  const names: string[] =
    positionals.length > 0
      ? positionals
      : await page.evaluate(
          async (dir) => Object.keys((await import(/* @vite-ignore */ `/@fs${dir}/packages/audio/src/lab/scenes.ts`)).audioScenes),
          root,
        )
  for (const name of names) {
    const t0 = Date.now()
    const r = await page.evaluate(
      async ({ dir, name }) => {
        const [{ bounce }, { audioScenes }] = await Promise.all([
          import(/* @vite-ignore */ `/@fs${dir}/packages/audio/src/index.ts`),
          import(/* @vite-ignore */ `/@fs${dir}/packages/audio/src/lab/scenes.ts`),
        ])
        const scene = audioScenes[name]
        if (!scene) throw new Error(`No scene called ${name}. Scenes: ${Object.keys(audioScenes).join(', ')}`)
        const log: string[] = []
        let most = 0
        const watched = {
          ...scene,
          at: [
            [
              0,
              (a: any) => {
                const start = a.mixer.ctx.currentTime
                a.onPlay = (n: string) => log.push(`${(a.mixer.ctx.currentTime - start).toFixed(2)} ${n}`)
                const update = a.update.bind(a)
                a.update = (dt: number) => {
                  update(dt)
                  most = Math.max(most, a.voiceCount)
                }
              },
            ],
            ...(scene.at ?? []),
          ],
        }
        const b = await bounce(watched)
        // Strings travel faster than arrays of numbers.
        const pack = (x: Float32Array) => {
          const bytes = new Uint8Array(x.buffer, x.byteOffset, x.byteLength)
          let s = ''
          for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768))
          return btoa(s)
        }
        return {
          about: scene.about as string,
          rate: b.rate as number,
          channels: b.channels.map(pack) as string[],
          log,
          most,
          megabytes: b.audio.bank.megabytes + b.audio.music.orchestra.megabytes,
          notes: b.audio.music.counts as { played: number; borrowed: number; missed: number },
        }
      },
      { dir: root, name },
    )
    const channels = r.channels.map((c) => {
      const b = Buffer.from(c, 'base64')
      return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
    })
    const q = report(channels, r.rate)
    console.log(`\n${name}: ${r.about}`)
    console.log(
      `  ${q.loudness.toFixed(1)} LUFS, peak ${q.peak.toFixed(1)} dB, crest ${q.crest.toFixed(0)}, ${r.most} voices at most, ${r.megabytes.toFixed(0)} MB, ${r.log.length} sounds, ${((Date.now() - t0) / 1000).toFixed(0)} s to record`,
    )
    if (q.broken || Math.abs(q.dc) > 0.002) console.log(`  PROBLEM: ${q.broken ? 'broken samples' : 'DC offset'}`)
    if (r.notes.played + r.notes.missed > 0)
      console.log(`  music: ${r.notes.played} notes, ${r.notes.borrowed} on a neighbor's sample, ${r.notes.missed} dropped`)
    const slot = Number(o.seconds) * r.rate
    const by: string[] = []
    // Short slots hold less than one window of the standard measure, so take their loudest 100 ms instead.
    const measure = slot < 0.4 * r.rate ? punch : loudness
    for (let i = 0; i + slot <= channels[0].length; i += slot) {
      const part = channels.map((c) => c.subarray(i, i + slot))
      const [left, right] = part.map((c) => measure([c], r.rate))
      const lean = Math.round(left - right)
      by.push(`${measure(part, r.rate).toFixed(0)}${lean > 2 ? `(L+${lean})` : lean < -2 ? `(R+${-lean})` : ''}`)
    }
    console.log(`  LUFS by ${o.seconds} s, with how far it leans left or right: ${by.join(' ')}`)
    console.log(`  ${[...new Set(r.log)].slice(0, 26).join(', ')}`)
    const p = new Picture(1220, 330)
    drawSound(p, 8, 8, 1204, 314, name, channels, r.rate)
    writeFileSync(join(out, `live-${name}.png`), p.png())
    if (o.wav) writeFileSync(join(out, `live-${name}.wav`), wav(channels, r.rate))
  }
} finally {
  await browser.close()
  server.stop()
}
if (bad > 0) console.log(`\n${bad} errors in the console`)
process.exit(bad > 0 ? 1 : 0)
