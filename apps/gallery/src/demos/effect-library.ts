import { type Effect, type EffectDef, effectFamilies } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { at, stage } from './lib/fx-stage.ts'
import { place, traveler } from './lib/props.ts'

/** Dust and chips are lit by the sun, so they show best before it sets. */
const daylight: Record<string, number> = { 'Material hits': 17.6, Movement: 17.6 }

/** Shown when no family or effect is picked. */
const best = [
  'impact-fire',
  'impact-frost',
  'impact-lightning',
  'parry',
  'slash-heavy',
  'heal',
  'level-up',
  'summon',
  'aura',
  'portal',
  'impact-void',
  'impact-water',
  'explosion',
  'ward',
  'light-swords',
]

/** Effects that happen to someone, and what becomes of them. */
const cast: Record<string, ((fx: Effect, who: THREE.Object3D) => void) | null> = {
  heal: null,
  buff: null,
  debuff: null,
  'level-up': null,
  blessing: null,
  aura: null,
  burning: null,
  frozen: null,
  shocked: null,
  poisoned: null,
  stunned: null,
  'charge-up': null,
  ward: null,
  'teleport-out': (fx, who) => void fx.at(0.22, () => void (who.visible = false)),
  'teleport-in': (fx, who) => {
    who.visible = false
    fx.at(0.16, () => void (who.visible = true))
  },
  summon: (fx, who) => {
    who.visible = false
    fx.at(1.02, () => void (who.visible = true))
  },
  'death-dissolve': (fx, who) => void fx.dissolve(who, { seconds: 1.3 }),
}

/** Whatever else a game's files export, these are its effects, alone or in lists. */
const effectsIn = (brought: Record<string, unknown>): EffectDef[] => {
  const all = Object.values(brought).flat() as Partial<EffectDef>[]
  return [...new Set(all)].filter((d): d is EffectDef => typeof d?.build === 'function' && typeof d.id === 'string' && !!d.seconds)
}

const query = new URLSearchParams(location.search)
const peakOf = (d: EffectDef) => d.peak ?? (d.seconds === Number.POSITIVE_INFINITY ? 1.4 : Math.min(0.35, d.seconds * 0.3))
const link = (key: string, value: string) => {
  const q = new URLSearchParams(location.search)
  for (const k of ['fx', 'family']) q.delete(k)
  q.set(key, value)
  return `?${q}`
}

export default demo({
  title: 'Effect library',
  about:
    'Every named effect in the factory. Pick one from the list, or add fx, palette, scale, hour, or family to the address. To see your own, add with and the path of the file that exports them.',
  techniques: ['particle-systems', 'magic'],
  shotAt: 1.6,
  async setup(ctx) {
    const { look, render, game } = ctx
    const one = query.get('fx')
    const palette = query.get('palette') ?? undefined
    const scale = Number(query.get('scale') ?? 1)
    const own = effectsIn(ctx.brought)
    const families: Record<string, EffectDef[]> = own.length ? { 'This game': own, ...effectFamilies } : effectFamilies
    const home = one ? Object.keys(families).find((f) => families[f].some((d) => d.id === one)) : query.get('family')
    const vfx = await stage(ctx, { hour: Number(query.get('hour') ?? daylight[home ?? ''] ?? 19.1), figure: false, stones: !!one })
    vfx.define(...own)
    const labels: { el: HTMLElement; p: THREE.Vector3 }[] = []
    const ui = document.getElementById('ui') as HTMLElement
    const shot = query.has('shot')

    const people = new Map<string, THREE.Object3D>()
    const play = (d: EffectDef, p: THREE.Vector3, k: number, quiet: boolean, pace?: number) => {
      const up = d.frame === 'flight' ? 1.1 * k : d.id === 'stunned' ? 1.72 * k : 0
      const from = p.clone().add(at(0, up, 0))
      const fx = vfx.play(d.id, {
        at: from,
        dir: at(0.75, 0, -0.65),
        target: from.clone().add(at(5 * k, 1.2 * k, -2.5 * k)),
        scale: k,
        palette: palette ?? d.palette,
        quiet,
        pace,
      })
      const who = people.get(d.id)
      if (who) {
        who.visible = true
        cast[d.id]?.(fx, who)
      }
      return fx
    }
    const standIn = (d: EffectDef, p: THREE.Vector3, k: number) => {
      if (!(d.id in cast)) return
      const who = traveler()
      people.set(d.id, who)
      render.add(place(who, p.x, p.y, p.z, k, 2.6))
    }

    if (one) {
      const d = vfx.library.get(one)
      if (!d) throw new Error(`No effect named "${one}". Try: ${[...vfx.library.keys()].join(', ')}`)
      const r = (d.reach ?? 2.2) * scale
      const eye = 0.75 + r * 0.42
      look([r * 0.5, eye, r * 2.5], [0, d.frame === 'flight' ? 1.1 * scale : r * 0.38, 0], 50)
      const endless = d.seconds === Number.POSITIVE_INFINITY
      standIn(d, at(0, 0, 0), scale)
      let live = play(d, at(0, 0, 0), scale, false)
      let t = 0
      // Long enough for smoke to climb before it starts over.
      const cycle = (endless ? 12 : d.seconds + 0.9) * live.pace
      game.system('update', 500, 'gallery:replay', (dt) => {
        t += dt
        if (endless && t > cycle - 1 && !live.stopping) live.stop()
        if (t < cycle) return
        t = 0
        live = play(d, at(0, 0, 0), scale, false)
      })
      const text = document.createElement('div')
      text.style.cssText =
        'position:fixed;left:24px;bottom:20px;font:600 20px system-ui;color:#fff;text-shadow:0 1px 6px #000;max-width:40em'
      text.innerHTML = `${d.id}<br><span style="font-weight:400;font-size:14px;opacity:.85">${d.about}</span>`
      ui.append(text)
    } else {
      const family = query.get('family')
      const list = family ? families[family] : own.length ? own : best.map((id) => vfx.library.get(id) as EffectDef)
      if (!list) throw new Error(`No family "${family}". Try: ${Object.keys(families).join(', ')}`)
      const page = Number(query.get('page') ?? 0)
      const per = Number(query.get('per') ?? 15)
      const shown = list.slice(page * per, page * per + per)
      const n = shown.length
      const cols = Math.min(Number(query.get('cols') ?? (n <= 9 ? 3 : n <= 12 ? 4 : 5)), n)
      const rows = Math.ceil(shown.length / cols)
      // Far back with a long lens, so effects in every row look the same size.
      const far = Math.max(cols * 4.4 + 1.8, rows * 6)
      look([0, far * 0.55, far], [0, 0.35, 0], 30)
      // Wide enough apart to read alone, and close enough to see together.
      const gap = 4.3
      const cell = 1.9
      shown.forEach((d, i) => {
        const row = Math.floor(i / cols)
        const inRow = Math.min(cols, shown.length - row * cols)
        const p = at(((i % cols) - (inRow - 1) / 2) * gap, 0, (row - (rows - 1) / 2) * 6.4)
        const k = Math.min(Number(query.get('most') ?? 1.4), cell / (d.reach ?? 2.2))
        standIn(d, p, k)
        const label = document.createElement('a')
        label.textContent = d.id
        label.href = link('fx', d.id)
        label.style.cssText =
          'position:fixed;transform:translate(-50%,0);font:600 13px system-ui;color:#fff;text-decoration:none;text-shadow:0 1px 4px #000,0 0 10px #000'
        ui.append(label)
        labels.push({ el: label, p: p.clone().add(at(0, 0, 1.7)) })
        // Start each one so that all of them reach their best moment together.
        const lead = Number(query.get('sync') ?? 0) ? 0 : Math.max(0, 1.6 - peakOf(d))
        const endless = d.seconds === Number.POSITIVE_INFINITY
        const cycle = endless ? 5 : Math.max(2.4, d.seconds + 0.6)
        let t = -lead
        let live = null as ReturnType<typeof play> | null
        game.system('update', 500, `gallery:replay:${d.id}`, (dt) => {
          t += dt
          if (t < 0) return
          if (!live) live = play(d, p, k, true, 1)
          else if (endless && t > cycle - 0.8) live.stop()
          if (t > cycle) {
            t = 0
            live = null
          }
        })
      })
    }

    if (!shot) {
      const nav = document.createElement('nav')
      nav.style.cssText =
        'position:fixed;top:12px;right:12px;bottom:12px;width:190px;overflow:auto;font:13px/1.55 system-ui;background:#0009;border-radius:10px;padding:10px 14px'
      for (const [name, list] of Object.entries(families)) {
        const head = document.createElement('a')
        head.href = link('family', name)
        head.textContent = name
        head.style.cssText = 'display:block;margin-top:8px;color:#ffd98a;font-weight:600;text-decoration:none'
        nav.append(head)
        for (const d of list) {
          const a = document.createElement('a')
          a.href = link('fx', d.id)
          a.textContent = d.id
          a.title = d.about
          a.style.cssText = `display:block;color:#fff;text-decoration:none;opacity:${d.id === one ? 1 : 0.75}`
          nav.append(a)
        }
      }
      ui.append(nav)
      console.info(`${vfx.library.size} effects`)
    }

    const v = new THREE.Vector3()
    game.system('update', 990, 'gallery:labels', () => {
      for (const { el, p } of labels) {
        v.copy(p).sub(game.origin).project(render.camera)
        el.style.left = `${(v.x * 0.5 + 0.5) * 100}%`
        el.style.top = `${(0.5 - v.y * 0.5) * 100}%`
      }
    })
  },
})
