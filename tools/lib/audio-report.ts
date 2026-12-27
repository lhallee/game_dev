/**
 * See and measure sounds without hearing them.
 *
 *   node tools/lib/audio-report.ts                      every sound: numbers and problems
 *   node tools/lib/audio-report.ts "fire/*" --sheet     draw waveforms and spectrograms to .shots/audio
 *   node tools/lib/audio-report.ts "ui/*" --wav         also write WAV files
 *   node tools/lib/audio-report.ts "lantern/*" --load games/mine/src/sounds.ts    a game's own sounds
 *   node tools/lib/audio-report.ts --names              write the list in packages/audio/SOUNDS.md
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { allSounds, matchSounds } from '../../packages/audio/src/sounds/index.ts'
import { report } from '../../packages/audio/src/synth/analyze.ts'
import { levels, renderSound } from '../../packages/audio/src/synth/render.ts'
import { drawSound, Picture, wav } from './audio-image.ts'

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    sheet: { type: 'boolean' },
    wav: { type: 'boolean' },
    columns: { type: 'string', default: '5' },
    all: { type: 'boolean' },
    quiet: { type: 'boolean' },
    names: { type: 'boolean' },
    load: { type: 'string', multiple: true },
  },
})
for (const file of o.load ?? []) await import(pathToFileURL(resolve(file)).href)
if (o.names) {
  writeNames()
  process.exit(0)
}
const out = join(resolve(import.meta.dirname, '../..'), '.shots/audio')
mkdirSync(out, { recursive: true })
const names = positionals.length > 0 ? positionals.flatMap((p) => matchSounds(p)) : allSounds().map((s) => s.name)
if (names.length === 0)
  throw new Error(`No sound matches ${positionals.join(', ')}. For a game's own sounds, add --load with the file that registers them.`)
const defs = names.map((n) => allSounds().find((s) => s.name === n)).filter((s) => s !== undefined)

let slowest = 0
let total = 0
const rows: string[] = []
const pictures: { name: string; channels: Float32Array[]; rate: number; note: string }[] = []
let trouble = 0
for (const d of defs) {
  const takes = o.all ? (d.variations ?? 3) : 1
  for (let v = 0; v < takes; v++) {
    const t0 = performance.now()
    const r = renderSound(d, v)
    const ms = performance.now() - t0
    slowest = Math.max(slowest, ms)
    total += ms
    const m = report(r.channels, r.rate)
    const target = levels[d.loudness] + (d.level ?? 0)
    const level = r.loop ? m.loudness : m.punch
    const problems = [
      m.broken && 'NOT A NUMBER',
      m.peak < -40 && 'SILENT',
      m.peak > -0.9 && 'TOO HOT',
      Math.abs(m.dc) > 0.003 && 'DC OFFSET',
      !r.loop && m.edges > 0.03 && 'CLICKS AT EDGE',
      level < target - 4 && `LIMITED ${(level - target).toFixed(1)}`,
      m.silence > 0.6 && !r.loop && `MOSTLY SILENT ${(m.silence * 100).toFixed(0)}%`,
    ].filter(Boolean)
    if (problems.length > 0) trouble++
    rows.push(
      `${`${d.name}${takes > 1 ? `#${v}` : ''}`.padEnd(30)} ${m.seconds.toFixed(2).padStart(5)}s ${m.channels}ch  peak ${m.peak.toFixed(1).padStart(6)}  level ${level.toFixed(1).padStart(6)}  crest ${m.crest.toFixed(0).padStart(3)}  bright ${m.centroid.toFixed(0).padStart(5)}Hz  attack ${(m.attack * 1000).toFixed(0).padStart(4)}ms  fall ${m.decay.toFixed(2)}s  ${ms.toFixed(0).padStart(4)}ms  ${problems.join(', ')}`,
    )
    if (o.sheet) pictures.push({ name: d.name, channels: r.channels, rate: r.rate, note: `${m.seconds.toFixed(2)}s` })
    if (o.wav) writeFileSync(join(out, `${d.name.replaceAll('/', '_')}${takes > 1 ? `_${v}` : ''}.wav`), wav(r.channels, r.rate))
  }
}
if (!o.quiet) console.log(rows.join('\n'))
else console.log(rows.filter((r) => !/ {2}$/.test(r)).join('\n'))
console.log(
  `\n${defs.length} sounds, ${trouble} with problems. Rendering took ${(total / 1000).toFixed(1)}s, slowest ${slowest.toFixed(0)}ms.`,
)

if (o.sheet) {
  const cols = Number(o.columns)
  const cw = 250
  const ch = 150
  const per = cols * 5
  for (let s = 0; s * per < pictures.length; s++) {
    const page = pictures.slice(s * per, (s + 1) * per)
    const p = new Picture(cols * (cw + 8) + 8, Math.ceil(page.length / cols) * (ch + 10) + 8)
    for (const [i, it] of page.entries())
      drawSound(p, 8 + (i % cols) * (cw + 8), 8 + Math.floor(i / cols) * (ch + 10), cw, ch, it.name, it.channels, it.rate, it.note)
    const path = join(out, `sheet-${s + 1}.png`)
    writeFileSync(path, p.png())
    console.log(path)
  }
}

/** Everything that can be played, by group, for people and agents choosing sounds. */
function writeNames() {
  const groups = new Map<string, string[]>()
  for (const s of allSounds()) {
    const [group, thing] = s.name.split('/')
    groups.set(group, [...(groups.get(group) ?? []), s.loop ? `${thing}*` : thing])
  }
  const text = `# Sounds

Written by \`node tools/lib/audio-report.ts --names\`. Change the definitions in \`src/sounds\`, not this file.

${allSounds().length} sounds, named \`group/thing-detail\`. A name with a detail that doesn't exist plays the plain one.
Sounds marked with * are loops: keep the handle from \`play\` and stop it.

| Group | Sounds |
| --- | --- |
${[...groups].map(([g, list]) => `| \`${g}/\` | ${list.join(', ')} |`).join('\n')}
`
  const path = join(resolve(import.meta.dirname, '../..'), 'packages/audio/SOUNDS.md')
  writeFileSync(path, text)
  console.log(`${path}: ${allSounds().length} sounds in ${groups.size} groups`)
}
