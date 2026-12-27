import { aiModule } from '@gf/ai'
import { Bot, skills } from '@gf/ai/lab'
import { aiViewModule } from '@gf/ai/view'
import '@gf/ai/bosses/samples'
import '@gf/ai/enemies/samples'
import type { Boss, BossFight } from '@gf/ai/bosses/fight'
import '@gf/ai/view/samples'
import { reachOf } from '@gf/ai/attacks/area'
import { audioModule } from '@gf/audio'
import { Combatant, combatModule, Fighter } from '@gf/combat'
import { at, clamp, DEG, damp, dampAngle, type Entity, type Game, Order, Player, Transform, yawOf } from '@gf/core'
import { cameraModule, lookFrom, Motor, movementModule, type Pose, playerModule, type Rig } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { procgenModule } from '@gf/procgen'
import { folio, type UiService, uiModule } from '@gf/ui'
import { vfxModule } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { combatFx } from './lib/combat-fx.ts'
import { duelists } from './lib/duelist.ts'
import { mirrorSea } from './lib/mirror-sea.ts'
import { type Performance, takeOver } from './lib/takeover.ts'

const params = new URLSearchParams(location.search)
const still = params.has('shot')

export default demo({
  title: 'Boss fights',
  about:
    'A fight made of data: phases, patterns, warnings, and openings. Colors on the ground say what to do about each attack. Watch someone good at it, then click to try.',
  techniques: ['boss-fights', 'magic', 'planar-reflections'],
  shotAt: 4.4,
  async setup(ctx) {
    const { game, render } = ctx
    await game.use(procgenModule(), physicsModule(), movementModule(), cameraModule(), playerModule(), combatModule(), vfxModule())
    await game.use(aiModule({ seed: params.get('seed') ?? 4 }), aiViewModule({ debug: params.has('debug') }))
    await game.use(uiModule({ theme: folio, root: document.getElementById('ui'), instant: still, devTools: false, hotkeys: {} }))
    if (!still) await game.use(audioModule())
    render.environment.setTimeOfDay(Number(params.get('hour') ?? 19.3))
    mirrorSea(ctx)

    const cast = duelists(ctx)
    const duel = new Duel(game, params.get('boss') ?? 'the-orrery')
    duel.onHero = (e) => void cast.add(e, 'swordsman', 'heavy')
    // The other bosses bring models of their own. The fencer is a person.
    duel.onBoss = (b) => b.def.look === 'fencer' && void cast.add(b.entity, 'dancer', 'heavy')
    combatFx(ctx, { palette: () => 'blade', bodies: () => cast.list })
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
      at(0, 0, 10.5),
      Player(),
      Motor({ profile: 'hero', yaw: 0 }),
      Combatant({ team: 'heroes', hp, maxHp: hp, poise: 45, maxPoise: 45 }),
      Fighter({ weapons: ['longsword'] }),
    )
    this.onHero(this.hero)
    this.bot = new Bot(this.game, this.hero, skills.expert, { flasks: 3, seed: 5 })
    const fight = ai.fight(this.boss, new THREE.Vector3(), { start: true, intro: !still && !again, retry: false, yaw: Math.PI })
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

/** Stays behind the hero's shoulder with the boss in view, and steps back when something huge is coming. */
class HeroRig implements Rig {
  private readonly duel: Duel
  private yaw = 0
  private wide = 0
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
    let huge = 0
    for (const s of game.service('ai').strikes.active) if (reachOf(s.telegraph.area) > 13) huge = 1
    const snap = this.fresh
    this.fresh = false
    const yaw = apart > 0.5 ? yawOf(dx, dz) : this.yaw
    // Offset to one side, so the hero never stands in front of what they fight.
    this.yaw = snap ? yaw : dampAngle(this.yaw, yaw, 2.4, dt)
    this.wide = snap ? huge : damp(this.wide, huge, 1.6, dt)
    mid.set(h.x + dx * 0.42, h.y + tall * 0.42 + 0.35 + this.wide * 0.5, h.z + dz * 0.42)
    if (snap) this.at.copy(mid)
    for (const k of ['x', 'y', 'z'] as const) this.at[k] = damp(this.at[k], mid[k], 6, dt)
    const back = 4.6 + clamp(4 - apart * 0.4, 0, 3) + this.wide * 2.6
    const side = this.yaw + 24 * DEG
    eye.set(h.x + Math.sin(side) * back, h.y + 1.5 + this.wide * 0.9, h.z + Math.cos(side) * back)
    out.position.copy(eye)
    lookFrom(out.position, this.at, 0, out.quaternion)
    out.fov = 46 + this.wide * 10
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
