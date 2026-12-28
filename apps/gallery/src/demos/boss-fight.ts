import { aiModule } from '@gf/ai'
import { Bot, skills } from '@gf/ai/lab'
import { aiViewModule } from '@gf/ai/view'
import '@gf/ai/bosses/samples'
import '@gf/ai/enemies/samples'
import type { Boss, BossFight } from '@gf/ai/bosses/fight'
import '@gf/ai/view/samples'
import { reachOf } from '@gf/ai/attacks/area'
import { animModule } from '@gf/anim'
import { audioModule } from '@gf/audio'
import { Combatant, combatModule, Fighter } from '@gf/combat'
import { at, clamp, DEG, damp, dampAngle, type Entity, type Game, Order, Player, Transform, yawOf } from '@gf/core'
import { cameraModule, lookFrom, Motor, movementModule, type Pose, playerModule, type Rig } from '@gf/movement'
import { Layer, physicsModule } from '@gf/physics'
import { procgenModule } from '@gf/procgen'
import { folio, type UiService, uiModule } from '@gf/ui'
import { vfxModule } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { combatFx } from './lib/combat-fx.ts'
import { mirrorSea } from './lib/mirror-sea.ts'
import { dresser, type Performance, takeOver } from './lib/takeover.ts'

const params = new URLSearchParams(location.search)
const still = params.has('shot')
/** The hero looks west, so the boss stands against the last of the light. */
const WEST = 90 * DEG

export default demo({
  title: 'Boss fights',
  about:
    'A fight made of data: phases, patterns, warnings, and openings. Colors on the ground say what to do about each attack. Watch someone good at it, then click to try.',
  techniques: ['boss-fights', 'magic', 'planar-reflections'],
  shotAt: 4.4,
  async setup(ctx) {
    const { game, render } = ctx
    await game.use(
      procgenModule(),
      physicsModule(),
      movementModule(),
      cameraModule(),
      playerModule(),
      combatModule(),
      vfxModule(),
      animModule(),
    )
    await game.use(aiModule({ seed: params.get('seed') ?? 4 }), aiViewModule({ debug: params.has('debug') }))
    await game.use(uiModule({ theme: folio, root: document.getElementById('ui'), instant: still, devTools: false, hotkeys: {} }))
    if (!still) await game.use(audioModule())
    // Eyes adapt to dusk until it looks like noon. Held back, the sky keeps its color and the magic stands out.
    render.environment.exposureBias = -0.8
    render.environment.setTimeOfDay(Number(params.get('hour') ?? 17.75))
    mirrorSea(ctx, WEST)

    const cast = dresser(game)
    const duel = new Duel(game, params.get('boss') ?? 'the-orrery')
    duel.onHero = (e) => cast.add(e, 'swordsman')
    duel.onBoss = (b) => cast.add(b.entity, b.def.look)
    combatFx(ctx, { palette: () => 'hero-steel', bodies: () => cast.list })
    hud(game, duel)

    duel.start('watch')
    takeOver(ctx, duel, new HeroRig(duel))
  },
})

/** One hero against one boss, played by a bot until someone takes over. */
class Duel implements Performance {
  readonly game: Game
  readonly boss: string
  hero: Entity = -1
  fight: BossFight | null = null
  mode: 'watch' | 'play' = 'watch'
  readonly facing = WEST
  onHero: (e: Entity) => void = () => {}
  onBoss: (b: Boss) => void = () => {}
  private bot: Bot | null = null
  private over = 0

  constructor(game: Game, boss: string) {
    this.game = game
    this.boss = boss
    game.system('fixed', Order.fixed.intent + 20, 'duel', (dt) => {
      if (this.mode === 'watch') this.bot?.step(dt)
      const f = this.fight
      if (!f) return
      this.over = f.state === 'won' || f.state === 'lost' ? this.over + dt : 0
      if (this.over > (f.state === 'won' ? 7 : 3)) this.start(this.mode)
    })
  }

  get rival(): Entity | null {
    return this.fight?.bosses[0].entity ?? null
  }

  start(mode: 'watch' | 'play') {
    const { world } = this.game
    const ai = this.game.service('ai')
    this.mode = mode
    this.over = 0
    const again = this.fight !== null
    this.fight?.dispose()
    if (world.exists(this.hero)) world.destroy(this.hero)
    // The show should end well more often than not.
    const hp = mode === 'watch' ? 140 : 160
    this.hero = world.spawn(
      at(10.5, 0, 0),
      Player(),
      Motor({ profile: 'hero', yaw: WEST }),
      Combatant({ team: 'heroes', hp, maxHp: hp, poise: 45, maxPoise: 45 }),
      Fighter({ weapons: ['longsword'] }),
    )
    this.onHero(this.hero)
    this.bot = new Bot(this.game, this.hero, skills.expert, { flasks: 3, seed: 5 })
    const fight = ai.fight(this.boss, new THREE.Vector3(), { start: true, intro: !still && !again, retry: false, yaw: WEST + Math.PI })
    this.fight = fight
    this.onBoss(fight.bosses[0])
    if (still) this.showpiece(fight, params.get('act') ?? 'both-hands')
  }

  /** For screenshots: perform these attacks in order, from the start. */
  private showpiece(f: BossFight, acts: string) {
    const [boss] = f.bosses
    if (acts === 'none') return
    // Nothing may cut the list short.
    if (boss.mind.body) boss.mind.body.poise = boss.mind.body.maxPoise = 1e6
    f.timeline.after(0.4, () =>
      boss.mind.play(
        'show',
        function* (me) {
          for (;;)
            for (const id of acts.split(',')) {
              yield* me.attack(id)
              yield 0.5
            }
        },
        9,
      ),
    )
  }
}

const mid = new THREE.Vector3()
const eye = new THREE.Vector3()
const chest = new THREE.Vector3()
/** Where the camera may stand, from straight behind the hero. The first is best. */
const SIDES = [24, -24, 54, -54, 84, -84].map((d) => d * DEG)

/** Stays behind the hero's shoulder with the boss in view, and steps back when something huge is coming. */
class HeroRig implements Rig {
  private readonly duel: Duel
  private yaw = 0
  private wide = 0
  private pitch = 0
  private side = SIDES[0]
  private better = 0
  private swing = SIDES[0]
  private readonly at = new THREE.Vector3()
  private fresh = true
  constructor(duel: Duel) {
    this.duel = duel
  }
  enter() {
    this.fresh = true
  }
  update(dt: number, out: Pose) {
    const { game, hero, fight } = this.duel
    const { world } = game
    const h = world.get(hero, Transform)?.viewPosition
    if (!h || !fight) return
    const foe = fight.bosses[0]
    const b = world.exists(foe.entity) ? foe.t.viewPosition : fight.at
    const tall = foe.def.height ?? 3
    const [dx, dz] = [b.x - h.x, b.z - h.z]
    const apart = Math.hypot(dx, dz)
    let far = 0
    for (const s of game.service('ai').strikes.active) if (reachOf(s.telegraph.area) > 13) far = 1
    const snap = this.fresh
    this.fresh = false
    const yaw = apart > 0.5 ? yawOf(dx, dz) : this.yaw
    // Offset to one side, so the hero never stands in front of what they fight.
    this.yaw = snap ? yaw : dampAngle(this.yaw, yaw, 2.4, dt)
    this.wide = snap ? far : damp(this.wide, far, 1.6, dt)
    mid.set(h.x + dx * 0.42, 0, h.z + dz * 0.42)
    if (snap) this.at.copy(mid)
    for (const k of ['x', 'z'] as const) this.at[k] = damp(this.at[k], mid[k], 6, dt)
    // Giants need room. A duel between two people should fill the frame.
    const big = clamp((tall - 2) / 2.5, 0, 1)
    // Something as long as a house also comes much nearer than its middle.
    const girth = foe.def.radius ?? 1
    const huge = clamp((girth - 1.5) / 1.4, 0, 1)
    const back = 3.3 + big * 1.3 + huge * 2 + clamp(4 - apart * 0.4, 0, 0.8 + big * 2.2) + this.wide * (0.6 + big * 0.9)
    const stand = (side: number) =>
      eye.set(h.x + Math.sin(this.yaw + side) * back, h.y + 1.5 + this.wide * 0.9, h.z + Math.cos(this.yaw + side) * back)
    const physics = game.service('physics')
    chest.copy(h).y += 1.2
    const open = (side: number) => physics.clear(chest, stand(side), { layers: Layer.terrain | Layer.static | Layer.dynamic })
    // Step around whatever comes between, and back again once the best place has been open for a while.
    this.better = open(SIDES[0]) ? this.better + dt : 0
    if (this.better > 1) this.side = SIDES[0]
    else if (!open(this.side)) this.side = SIDES.find(open) ?? this.side
    this.swing = snap ? this.side : damp(this.swing, this.side, 4, dt)
    stand(this.swing)
    out.position.copy(eye)
    out.fov = 46 + huge * 13 + this.wide * (3 + big * 5) * (1 - huge * 0.6)
    // The boss's head belongs just under its name, and the hero's feet inside the frame.
    const half = (out.fov / 2) * DEG
    const top = b.y + tall * (0.95 + big * 0.2 + huge * 0.15) - eye.y
    const head = Math.atan2(top, Math.max(2, Math.hypot(b.x - eye.x, b.z - eye.z) - huge * girth * 0.8))
    const feet = Math.atan2(h.y - eye.y, Math.hypot(h.x - eye.x, h.z - eye.z))
    const pitch = Math.min(head - half * 0.28, feet + half * 0.88)
    this.pitch = snap ? pitch : damp(this.pitch, pitch, 3, dt)
    const off = Math.hypot(this.at.x - eye.x, this.at.z - eye.z)
    lookFrom(out.position, mid.set(this.at.x, eye.y + Math.tan(this.pitch) * off, this.at.z), 0, out.quaternion)
  }
}

function hud(game: Game, duel: Duel) {
  const ui: UiService = game.service('ui')
  const h = ui.hud
  game.system('update', Order.update.ui - 5, 'boss-hud', () => {
    const c = game.world.get(duel.hero, Combatant)
    if (c && (h.health.value.value !== c.hp || h.health.value.max !== c.maxHp)) h.health.value = { value: c.hp, max: c.maxHp }
    h.combat.value = duel.fight?.locked ?? false
    const bar = duel.fight?.bars()[0] ?? null
    const was = h.boss.value
    if (bar?.hp !== was?.hp || bar?.stagger !== was?.stagger || bar?.phase !== was?.phase || !bar !== !was) h.boss.value = bar
  })
  game.events.on('ai:bark', (b) => {
    const boss = duel.fight?.bosses[0]
    const text = boss?.entity === b.entity ? boss.def.barks?.[b.line]?.[0] : undefined
    if (!text) return
    const said = { text }
    h.subtitle.value = said
    game.timeline.after(3, () => {
      if (h.subtitle.value === said) h.subtitle.value = null
    })
  })
}
