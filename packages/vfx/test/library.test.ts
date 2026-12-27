import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { findSound } from '../../audio/src/index.ts'
import { defineEffect, defineParticles, defineRune, effectFamilies, effectLibrary, elementPalettes } from '../src/index.ts'
import { crack, drawIn, embers, gone, rush, scar, shock } from '../src/library/index.ts'
import { headless, sameStage, skip } from './stage.ts'

const origin = new Vector3()
const target = new Vector3(4, 1, -5)

describe('effect library', () => {
  it('covers what games need, each under its own name', () => {
    expect(effectLibrary.length).toBeGreaterThanOrEqual(45)
    expect(new Set(effectLibrary.map((d) => d.id)).size).toBe(effectLibrary.length)
    const has = new Set(effectLibrary.map((d) => d.id))
    for (const e of Object.keys(elementPalettes)) expect(has, `impact-${e}`).toContain(`impact-${e}`)
    for (const m of ['stone', 'wood', 'flesh', 'metal', 'magic', 'dirt', 'snow', 'ice', 'water', 'leaves'])
      expect(has).toContain(`hit-${m}`)
    for (const d of effectLibrary) expect(d.about.length, d.id).toBeGreaterThan(12)
  })

  it('is listed in full in the README', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
    const rows = new Map(
      [...readme.matchAll(/^\| ([^|]+?)(?: \([^|]*\))? \| (`[^|]+`) \|$/gm)].map((m) => [m[1], m[2].replaceAll('`', '').split(', ')]),
    )
    for (const [family, list] of Object.entries(effectFamilies)) expect(rows.get(family), family).toEqual(list.map((d) => d.id))
  })

  it('can be added to the way the README shows', async () => {
    const { game, vfx } = await sameStage()
    vfx.define(
      defineEffect({
        id: 'starfall',
        about: 'A falling star bursts.',
        palette: 'gold',
        seconds: 1.6,
        reach: 3,
        peak: 0.4,
        build(fx) {
          drawIn(fx, 0.25, 2)
          fx.at(0.25, (f) => {
            crack(f, 3)
            shock(f, 4)
            f.ring({ style: 'line', radius: rush(3), life: 0.5, erode: gone })
              .burst(embers, 60)
              .light({
                bright: [
                  [0, 1.6],
                  [1, 0],
                ],
                reach: 10,
                life: 0.8,
              })
              .shake(0.4)
              .sound('light/impact')
            scar(f, 'scorch', 1.5, 6)
          })
        },
      }),
    )
    vfx.runes.define(
      defineRune({
        id: 'moon',
        elements: [
          { kind: 'ring', r: 1, width: 0.012, level: 1 },
          { kind: 'glyphs', r: 0.88, size: 0.13, count: 36, spin: 0.02 },
          { kind: 'star', r: 0.78, points: 7, skip: 3, spin: -0.03 },
        ],
      }),
    )
    const motes = defineParticles({
      id: 'fire-motes',
      sprite: 'ember',
      facing: 'motion',
      life: [0.8, 2],
      size: [0.02, 0.08],
      aim: 'up',
      cone: 60,
      speed: [1, 5],
      drag: 1.5,
      stretch: 0.03,
      turbulence: { amount: 0.5, size: 1.5, speed: 1 },
      heatOver: [
        [0, 0],
        [1, 0.7],
      ],
    })
    vfx.palettes.define('moss', { core: '#fff', hot: '#dfd', main: '#7a5', deep: '#364', edge: '#021' })
    const fx = vfx.play('starfall', { at: origin, palette: 'moss' }).burst(motes, 20)
    fx.rune({ design: 'moon', radius: 3, ground: true }).runes({ design: 'moon', count: 4, gap: 1.4, radius: 2 })
    game.advance(0.4)
    expect(vfx.gpu!.particles.pools.glow.ring.live).toBeGreaterThan(20)
    skip(game, 9)
    expect(vfx.active).toHaveLength(0)
  })

  it.each(Object.keys(effectFamilies))('plays every one of: %s', async (family) => {
    const { game, vfx } = await sameStage()
    const gpu = vfx.gpu!
    const sounds: string[] = []
    const off = game.events.on('sound', (s) => sounds.push(s.name))
    const heads: Record<string, number> = {}
    for (const [name, p] of Object.entries(gpu.particles.pools)) heads[name] = p.ring.head
    for (const d of effectFamilies[family]) {
      const fx = vfx.play(d.id, { at: origin, target })
      const endless = d.seconds === Number.POSITIVE_INFINITY
      let shown = false
      for (let t = 0; t < (endless ? 1.6 : (d.seconds ?? 1) * fx.pace + 0.2); t += 0.05) {
        // Trails only show behind something that moves.
        if (endless) fx.move(fx.position.clone().setX(t * 3))
        game.tick(0.05, { draw: false })
        shown ||= gpu.strips.count > 0
        // One bad number blanks a whole draw call, so look at every value sent to the GPU.
        for (const [kind, b] of gpu.batches) {
          shown ||= b.count > 0
          const bad = b.data.subarray(0, b.count * b.stride).findIndex((x) => !Number.isFinite(x))
          if (bad >= 0)
            throw new Error(`${d.id}: ${kind.name} instance ${Math.floor(bad / b.stride)}, slot ${bad % b.stride} at ${t.toFixed(1)} s`)
        }
      }
      if (endless) {
        if (!fx.alive) throw new Error(`${d.id} should run until stopped`)
        fx.stop()
      }
      for (const [name, p] of Object.entries(gpu.particles.pools)) {
        shown ||= p.ring.head > heads[name]
        heads[name] = p.ring.head
        let sum = 0
        for (const x of p.ring.data) sum += x
        if (!Number.isFinite(sum)) throw new Error(`${d.id}: bad number in ${name} particles`)
      }
      if (!shown) throw new Error(`${d.id} shows nothing`)
      // Marks on the ground may stay for a while; everything else should be over soon.
      for (let t = 0; fx.alive; t++) {
        if (t > 14 * fx.pace) throw new Error(`${d.id} never ends`)
        skip(game, 1)
      }
    }
    off()
    for (const s of sounds) expect(findSound(s), `sound "${s}"`).toBeDefined()
  })

  it('makes no sound and shakes nothing when quiet', async () => {
    const { game, vfx } = await headless()
    const heard: string[] = []
    game.events.on('sound', (s) => heard.push(s.name))
    game.events.on('camera:shake', () => heard.push('shake'))
    for (const d of effectLibrary) vfx.play(d.id, { at: origin, target, quiet: true }).at(1, (f) => f.stop())
    game.advance(6)
    expect(heard).toEqual([])
    vfx.play('explosion', { at: origin })
    game.advance(0.2)
    expect(heard).toContain('shake')
  })
})
