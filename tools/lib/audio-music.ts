/**
 * Read, measure, and draw music without hearing it.
 *
 *   node tools/lib/audio-music.ts                                review every mood of every score
 *   node tools/lib/audio-music.ts --levels                       and measure its loudness at low, middle, and high intensity (slow)
 *   node tools/lib/audio-music.ts long-road explore --draw       piano roll, waveform, and spectrogram
 *   node tools/lib/audio-music.ts iron-tide boss3 --wav --intensity 1 --phrases 3
 *   node tools/lib/audio-music.ts my-score --load games/mine/src/music.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { compose, freshMemory, type Phrase } from '../../packages/audio/src/music/composer.ts'
import { moodLevels, presence } from '../../packages/audio/src/music/mixing.ts'
import { renderMusic } from '../../packages/audio/src/music/offline.ts'
import { review, spell } from '../../packages/audio/src/music/review.ts'
import { allScores, type Mood, type MoodDef } from '../../packages/audio/src/music/score.ts'
import '../../packages/audio/src/music/scores/index.ts'
import { report } from '../../packages/audio/src/synth/analyze.ts'
import { drawSound, Picture, wav } from './audio-image.ts'

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    draw: { type: 'boolean' },
    wav: { type: 'boolean' },
    levels: { type: 'boolean' },
    notes: { type: 'boolean' },
    intensity: { type: 'string' },
    phrases: { type: 'string', default: '2' },
    from: { type: 'string', default: '0' },
    seed: { type: 'string', default: '1' },
    solo: { type: 'string' },
    load: { type: 'string', multiple: true },
  },
})
for (const file of o.load ?? []) await import(pathToFileURL(resolve(file)).href)
const [wantScore, wantMood] = positionals
const out = join(resolve(import.meta.dirname, '../..'), '.shots/audio')
mkdirSync(out, { recursive: true })
const percent = (v: number) => (Number.isNaN(v) ? '  -' : `${(v * 100).toFixed(0)}%`).padStart(4)

for (const s of allScores()) {
  if (wantScore && s.name !== wantScore) continue
  for (const mood of Object.keys(s.moods) as Mood[]) {
    if (wantMood && mood !== wantMood) continue
    let memory = freshMemory()
    const phrases: Phrase[] = []
    for (let i = 0; i < 12; i++) {
      const p = compose(s, { mood, index: i, seed: Number(o.seed), memory })
      memory = p.memory
      phrases.push(p)
    }
    const r = review(s, phrases)
    let line = `${s.name.padEnd(15)} ${mood.padEnd(8)} foreign ${percent(r.foreign)}  settled ${percent(r.settled)}  harsh ${percent(r.harsh)}  parallels ${r.parallels.toFixed(2)}  moves ${r.movement.toFixed(1)}  stepwise ${percent(r.stepwise)}  leap ${String(r.widestLeap).padStart(2)}  home ${percent(r.homecomings)}`
    if (o.levels) {
      const levels = (o.intensity ? [Number(o.intensity)] : [0.15, 0.6, 1]).map((intensity) => {
        const m = renderMusic(s, { mood, intensity, phrases: 1, from: 2, seed: Number(o.seed), rate: 24000 })
        const q = report(m.channels, m.rate)
        return `${q.loudness.toFixed(1)} (peak ${q.peak.toFixed(0)}, bright ${q.centroid.toFixed(0)})`
      })
      line = `${s.name.padEnd(15)} ${mood.padEnd(8)} LUFS ${levels.join('   ')}  aim for ${moodLevels[mood]} at 0.6`
    }
    console.log(line)
    if (o.notes) {
      for (const c of r.clashes) console.log(`   ${c.seconds.toFixed(2)}s at bar ${c.at.toFixed(2)}: ${c.notes}`)
      for (const p of phrases.slice(0, 6)) {
        console.log(`  ${p.index} ${p.melody}: ${p.chords.map((c) => c.chord.symbol).join(' ')}`)
        for (const part of Object.keys((s.moods[mood] as MoodDef).parts)) {
          const text = s.parts[part].role === 'melody' ? spell(p, part) : ''
          if (/\d/.test(text)) console.log(`      ${part}: ${text}`)
        }
      }
    }
    if (o.draw || o.wav) {
      const intensity = Number(o.intensity ?? 0.7)
      const m = renderMusic(s, {
        mood,
        intensity,
        phrases: Number(o.phrases),
        from: Number(o.from),
        seed: Number(o.seed),
        solo: o.solo?.split(','),
      })
      const q = report(m.channels, m.rate)
      console.log(
        `  ${q.seconds.toFixed(1)}s  loudness ${q.loudness.toFixed(1)} LUFS  peak ${q.peak.toFixed(1)}  crest ${q.crest.toFixed(1)}  bright ${q.centroid.toFixed(0)}Hz${q.broken ? '  NOT A NUMBER' : ''}`,
      )
      const name = `${s.name}-${mood}`
      if (o.wav) writeFileSync(join(out, `${name}.wav`), wav(m.channels, m.rate))
      if (o.draw) {
        const p = new Picture(1220, 620)
        roll(p, 10, 10, 1200, 300, s.moods[mood] as MoodDef, m.phrases, intensity, q.seconds)
        drawSound(p, 10, 320, 1200, 290, `${name} intensity ${intensity}`, m.channels, m.rate, `${q.loudness.toFixed(1)} lufs`)
        writeFileSync(join(out, `${name}.png`), p.png())
        console.log(`  ${join(out, `${name}.png`)}`)
      }
    }
  }
}

/** Notes as bars, one color per part, with drums in rows underneath. */
function roll(
  p: Picture,
  x: number,
  y: number,
  w: number,
  h: number,
  def: MoodDef,
  phrases: readonly Phrase[],
  intensity: number,
  seconds: number,
) {
  const parts = Object.keys(def.parts)
  const colors: [number, number, number][] = [
    [255, 170, 90],
    [110, 200, 255],
    [170, 230, 120],
    [240, 120, 170],
    [200, 150, 255],
    [255, 225, 120],
    [90, 220, 190],
    [255, 130, 110],
    [150, 170, 255],
    [220, 220, 220],
  ]
  const drums = [...new Set(phrases.flatMap((q) => q.events.filter((e) => e.drum).map((e) => e.drum as string)))]
  const drumH = drums.length * 8
  const top = y + 12
  const rows = h - drumH - 16
  p.rect(x, top, w, rows, [20, 22, 34])
  let at = 0
  for (const q of phrases) {
    for (let b = 0; b <= q.bars; b++) {
      const bx = x + ((at + b * q.meter.steps * q.step) / seconds) * w
      p.rect(bx, top, 1, h - 14, b % q.bars === 0 ? [90, 96, 130] : [44, 48, 70])
    }
    for (const e of q.events) {
      const here = presence(def, e.part, intensity)
      if (here <= 0.01) continue
      const c = colors[parts.indexOf(e.part) % colors.length]
      const k = (0.3 + 0.7 * e.velocity) * (0.35 + 0.65 * here)
      const color: [number, number, number] = [c[0] * k, c[1] * k, c[2] * k]
      const ex = x + ((at + e.at * q.step) / seconds) * w
      if (e.drum) p.rect(ex, top + rows + 4 + drums.indexOf(e.drum) * 8, 2, 6, color)
      else p.rect(ex, top + rows - 2 - ((e.midi - 28) / 72) * rows, Math.max(2, ((e.length * q.step) / seconds) * w - 1), 3, color)
    }
    at += q.length * q.step
  }
  let tx = x
  parts.forEach((n, i) => {
    if (presence(def, n, intensity) <= 0.01) return
    p.text(tx, y, n, colors[i % colors.length])
    tx += (n.length + 2) * 6
  })
}
