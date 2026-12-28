import type { Element } from '@gf/core'
import { hypot } from '@gf/core'
import type { DamageNumber, EnemyPlate, StatusEffect, UiService } from '@gf/ui'
import { Vector3 } from 'three'
import { type DemoContext, demo } from '../demo.ts'
import { land, meadow, pine, place, rock, rolling, stoneMaterial, traveler } from './lib/props.ts'
import { uiStage } from './lib/ui-stage.ts'

const height = (x: number, z: number) => rolling(x, z, 38, 4) * 1.6 * Math.min(1, hypot(x, z + 3) / 16)

/** A clearing with three figures in it. Kept small, because the picture on top is the point. */
function clearing({ render, look }: DemoContext) {
  render.add(land({ size: 260, segments: 90, height, grass: '#5d7a45', dry: '#a5985c' }))
  render.add(
    meadow({
      count: 3200,
      x: [-15, 15],
      z: [-26, 5],
      height,
      where: (x, z) => Math.min(1, Math.abs(x) / 7 + Math.max(0, -z - 9) / 10),
      size: 0.42,
    }),
  )
  const stone = stoneMaterial('#8b8a80', '#6f7d4a')
  for (const [x, z, s] of [
    [-5.4, -8.5, 1.1],
    [6.3, -10.5, 1.5],
    [7.4, -9, 0.7],
    [-8, -15, 1.8],
  ])
    render.add(place(rock(s, x * 7, stone), x, height(x, z) + s * 0.25, z))
  for (const [x, z, h] of [
    [-12, -21, 10],
    [-8.5, -26, 12],
    [-17, -25, 11],
    [10.5, -22, 11],
    [14, -27, 13],
    [18, -22, 10],
    [4.5, -34, 12],
    [-2.5, -37, 11],
  ])
    render.add(place(pine(h, x + h), x, height(x, z) - 0.2, z))
  render.environment.setTimeOfDay(16.2)
  look([0.9, 2.15, 5.6], [0.25, 1.35, -5], 46)
}

interface Foe {
  plate: EnemyPlate & { statuses: StatusEffect[] }
  at: Vector3
  body: ReturnType<typeof traveler>
  jolt: number
}

/** A fight that plays itself, so every part of the HUD has something to say. Yours to join: every shown key works. */
function skirmish({ game, render }: DemoContext, ui: UiService) {
  const { hud } = ui
  const hero = traveler('#3d5a80', '#e9dcc0')
  render.add(place(hero, -0.35, 0, 1.2, 1, 0.06))
  const foes: Foe[] = [
    { x: -2.3, z: -5.2, name: 'Grey Swimmer', level: 12, hp: 420, cloak: '#4b5753', kind: 'normal' as const },
    { x: 2.7, z: -6.6, name: 'Tide Warden', level: 15, hp: 900, cloak: '#6a4a3a', kind: 'elite' as const },
  ].map((f, i) => {
    const body = traveler(f.cloak, '#b9b3a2')
    render.add(place(body, f.x, height(f.x, f.z), f.z, f.kind === 'elite' ? 1.22 : 1, Math.PI + (i ? 0.35 : -0.35)))
    const at = new Vector3(f.x, height(f.x, f.z) + (f.kind === 'elite' ? 2.45 : 2.05), f.z)
    return {
      at,
      body,
      jolt: 0,
      plate: { id: i, at, name: f.name, level: f.level, hp: f.hp, maxHp: f.hp, kind: f.kind, poise: 1, statuses: [] },
    }
  })
  const chest = foes.map((f) => new Vector3(f.at.x, f.at.y - 0.9, f.at.z))
  const redraw = () => {
    hud.plates.value = foes.filter((f) => f.plate.hp > 0).map((f) => ({ ...f.plate }))
  }

  let combo = 0
  let total = 0
  let calm = 0
  const ranks = ['D', 'C', 'B', 'A', 'S']
  const strike = (i: number, amount: number, kind: DamageNumber['kind'] = 'normal', element?: Element) => {
    const f = foes[i]
    if (f.plate.hp <= 0) return
    f.plate.hp = Math.max(0, f.plate.hp - amount)
    f.plate.poise = Math.max(0, (f.plate.poise ?? 1) - amount / 700)
    f.jolt = kind === 'critical' ? 1 : 0.5
    combo++
    total += amount
    calm = 0
    hud.combo.value = { hits: combo, damage: total, rank: ranks[Math.min(4, Math.floor(combo / 6))], progress: (combo % 6) / 6 }
    hud.damage.emit({ at: { x: chest[i].x + Math.sin(combo * 2.4) * 0.35, y: chest[i].y + 0.45, z: chest[i].z }, amount, kind, element })
    hud.hit.emit(f.plate.hp ? (kind === 'critical' ? 'critical' : 'hit') : 'kill')
    redraw()
  }
  const wound = (amount: number, direction: number) => {
    hud.health.value = { ...hud.health.value, value: Math.max(24, hud.health.value.value - amount) }
    hud.hurt.emit({ amount, direction })
  }
  const spend = (id: string, amount: number) => {
    hud.resources.value = hud.resources.value.map((r) => (r.id === id ? { ...r, value: Math.max(0, r.value - amount) } : r))
  }
  const cast = (n: number) => {
    const a = hud.abilities.value[n]
    if (!a || a.empty || (a.cooldown > 0 && !a.charges)) return
    hud.abilities.value = hud.abilities.value.map((x, i) =>
      i !== n ? x : { ...x, charges: x.charges && x.charges - 1, cooldown: x.cooldown > 0 ? x.cooldown : x.cooldownMax },
    )
    if (a.element) spend('mana', 14)
    const target = foes[0].plate.hp > 0 ? 0 : 1
    for (let k = 0; k < (a.major ? 5 : 2); k++)
      strike(k % 2 ? target : 1 - target, a.major ? 96 : 58, a.major || k ? 'critical' : 'normal', a.element)
  }

  // --- the script ---
  type Cue = [number, () => void]
  const cues: Cue[] = [
    [0.1, () => hud.area.emit({ name: 'Harrow Reach', detail: 'Low water' })],
    [0.5, () => hud.toast.emit({ icon: 'herb', title: 'Salt Thyme', count: 3, rarity: 1 })],
    [
      4.4,
      () => {
        hud.combat.value = true
        hud.prompt.value = null
        hud.lockOn.value = { at: chest[0] }
        hud.reticle.value = { kind: 'circle', on: 'enemy', spread: 0.3, charge: 0 }
        redraw()
      },
    ],
    [
      4.8,
      () => {
        hud.subtitle.value = { speaker: 'Teodor', text: 'Keep your voice down. It hears the bell before you do.', direction: -70 }
      },
    ],
    ...Array.from(
      { length: 16 },
      (_, i): Cue => [5.2 + i * 0.42, () => strike(i % 5 === 4 ? 1 : 0, 21 + ((i * 37) % 19), i % 6 === 5 ? 'critical' : 'normal')],
    ),
    [6.6, () => cast(1)],
    [
      7.4,
      () => {
        foes[1].plate.threat = true
        redraw()
      },
    ],
    [
      8.1,
      () => {
        wound(74, 40)
        foes[1].plate.threat = false
        redraw()
      },
    ],
    [
      8.6,
      () => {
        foes[0].plate.statuses.push({ id: 'slow', name: 'Slow', icon: 'slow', kind: 'debuff', left: 6, duration: 8 })
        redraw()
      },
    ],
    [9, () => hud.toast.emit({ icon: 'quest', title: 'The Drowned Bell', detail: 'New step', tone: 'quest' })],
    [9.2, () => cast(3)],
    [
      10.4,
      () => {
        hud.subtitle.value = null
      },
    ],
    [12.4, () => cast(5)],
    [
      13.4,
      () => {
        hud.lockOn.value = null
        hud.boss.value = {
          id: 'bell',
          name: 'The Bellman',
          title: 'Keeper of the drowned hour',
          hp: 9000,
          maxHp: 9000,
          phase: 1,
          phases: 3,
          stagger: 0,
        }
      },
    ],
    ...Array.from(
      { length: 18 },
      (_, i): Cue => [
        14.6 + i * 0.5,
        () => {
          const b = hud.boss.value
          if (!b) return
          const hp = Math.max(1200, b.hp - 260 - ((i * 131) % 320))
          hud.boss.value = { ...b, hp, phase: hp < 6000 ? 2 : 1, stagger: ((b.stagger ?? 0) + 0.09) % 1, staggered: (b.stagger ?? 0) > 0.9 }
        },
      ],
    ),
    [16.2, () => wound(96, 185)],
    [17.6, () => wound(90, -30)],
    [
      21,
      () => {
        hud.health.value = { ...hud.health.value, value: hud.health.value.max }
        hud.toast.emit({ icon: 'potion', title: 'Red Kelp Tonic', detail: 'Health restored', tone: 'good' })
      },
    ],
    [
      24.5,
      () => {
        hud.boss.value = null
        hud.combat.value = false
        hud.reticle.value = { kind: 'dot', on: 'nothing', spread: 0, charge: 0 }
        hud.toast.emit({ title: 'Level 15', detail: 'One skill point to spend', tone: 'level', icon: 'star' })
      },
    ],
  ]
  const reset = () => {
    for (const f of foes) Object.assign(f.plate, { hp: f.plate.maxHp, poise: 1, threat: false, statuses: [] })
    combo = total = 0
    hud.combat.value = false
    hud.combo.value = null
    hud.plates.value = []
    hud.lockOn.value = null
    hud.prompt.value = { action: 'interact', label: 'Open the sluice gate', at: undefined }
    hud.reticle.value = { kind: 'dot', on: 'nothing', spread: 0, charge: 0 }
  }
  reset()
  hud.waypoints.value = [{ id: 'bell', at: { x: 13, y: 4.5, z: -42 }, icon: 'quest', label: '340 m', kind: 'quest' }]

  let t = 0
  let next = 0
  const forward = new Vector3()
  game.system('update', 40, 'demo:skirmish', (dt) => {
    t += dt
    for (; next < cues.length && cues[next][0] <= t; next++) cues[next][1]()
    if (t > 29) {
      t = next = 0
      reset()
    }
    hud.abilities.value.forEach((a, i) => {
      if (game.input.pressed(a.action)) cast(i)
    })
    if (hud.abilities.value.some((a) => a.cooldown > 0)) {
      hud.abilities.value = hud.abilities.value.map((a) => {
        if (a.cooldown <= 0) return a
        const cooldown = Math.max(0, a.cooldown - dt)
        const charges = a.maxCharges && cooldown === 0 ? Math.min(a.maxCharges, (a.charges ?? 0) + 1) : a.charges
        return {
          ...a,
          charges,
          cooldown: charges !== undefined && a.maxCharges && cooldown === 0 && charges < a.maxCharges ? a.cooldownMax : cooldown,
        }
      })
    }
    calm += dt
    if (calm > 3 && combo) {
      combo = total = 0
      hud.combo.value = null
    }
    for (const f of foes) {
      f.jolt *= Math.exp(-9 * dt)
      f.body.rotation.x = f.jolt * 0.3
      f.body.visible = f.plate.hp > 0
    }
    forward.set(0, 0, -1).applyQuaternion(render.view.quaternion)
    hud.heading.value = Math.round(((Math.atan2(forward.x, -forward.z) * 180) / Math.PI + 384) % 360)
  })
}

export default demo({
  title: 'Heads-up display',
  about:
    'A fight that plays itself: bars that remember what they lost, cooldowns, combos, enemy plates, a boss, and a compass. Parts fade when they have nothing to say. Press the keys shown to join in.',
  techniques: ['ui'],
  shotAt: 9.6,
  async setup(ctx) {
    clearing(ctx)
    const ui = await uiStage(ctx)
    ui.settings.set('gameplay.minimap', true)
    skirmish(ctx, ui)
  },
})
