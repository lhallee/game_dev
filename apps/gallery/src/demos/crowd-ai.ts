import { aiModule } from '@gf/ai'
import '@gf/ai/enemies/samples'
import { Bot, skills } from '@gf/ai/lab'
import { aiViewModule } from '@gf/ai/view'
import { audioModule } from '@gf/audio'
import { Combatant, combatModule, Fighter } from '@gf/combat'
import { at, DEG, damp, type Entity, type Game, Order, Player, Transform } from '@gf/core'
import { cameraModule, lookFrom, Motor, movementModule, type Pose, playerModule, type Rig } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { makeModel, procgenModule } from '@gf/procgen'
import { vfxModule } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { combatFx } from './lib/combat-fx.ts'
import { courtyard } from './lib/courtyard.ts'
import { type CastName, duelists } from './lib/duelist.ts'
import { type Performance, takeOver } from './lib/takeover.ts'

const params = new URLSearchParams(location.search)
const still = params.has('shot')

/** Who comes, and in what order. Each band asks for a different answer. */
const BANDS = [
  ['raider', 'raider', 'raider', 'raider-archer', 'sellsword-captain'],
  ['bulwark', 'raider', 'raider-archer', 'raider', 'raider-archer'],
  ['raider', 'raider', 'raider', 'raider', 'raider', 'raider-archer'],
]
const FIGURES: Record<string, CastName> = { raider: 'smith', 'raider-archer': 'hunter', 'sellsword-captain': 'captain', bulwark: 'guard' }

export default demo({
  title: 'Enemies with a plan',
  about:
    'They take turns, keep out of each other’s way, and call for cover. The overlay shows what each one sees, where it’s headed, and what it’s thinking. Click to fight them yourself; F2 hides the overlay.',
  techniques: ['melee'],
  shotAt: 5,
  async setup(ctx) {
    const { game } = ctx
    await game.use(procgenModule(), physicsModule(), movementModule(), cameraModule(), playerModule(), combatModule(), vfxModule())
    await game.use(aiModule({ seed: 11 }), aiViewModule({ debug: params.get('debug') !== '0' }))
    if (!still) await game.use(audioModule())
    const yard = courtyard(ctx, { day: true, height: 24, from: 60, tree: false })
    // Something to go around, and to hide behind.
    for (const [x, z, yaw, wide] of [
      [-4.4, 0.6, 0.35, 2.6],
      [4.7, -0.9, -0.5, 2.6],
      [0.3, -4.7, 0.05, 3.2],
    ])
      yard.put(
        makeModel(
          (b) => {
            b.use({ surface: 'cut-stone', bevel: 0.03, wear: 1, loose: 0.02 })
            for (let i = 0; i < 3; i++) b.box([wide - i * 0.45, 0.5, 0.5], { at: [i * 0.1, i * 0.5, 0], from: 'base' })
          },
          { seed: `${x}`, collide: 'box' },
        ),
        x,
        z,
        yaw,
      )

    const cast = duelists(ctx)
    const brawl = new Brawl(game)
    brawl.onSpawn = (e, kind) => {
      // Archers have no swings of their own, but should still be seen holding a bow.
      if (!game.world.has(e, Fighter)) game.world.add(e, Fighter({ weapons: ['bow'] }))
      cast.add(e, FIGURES[kind] ?? 'swordsman', 'heavy')
    }
    combatFx(ctx, { palette: (e) => (e === brawl.hero ? 'blade' : 'threat'), bodies: () => cast.list, fade: 3 })
    brawl.start('watch')
    takeOver(ctx, brawl, new Overlook(brawl))
  },
})

/** One hero against band after band, played by a bot until someone takes over. */
class Brawl implements Performance {
  readonly game: Game
  readonly rival = null
  hero: Entity = -1
  foes: Entity[] = []
  mode: 'watch' | 'play' = 'watch'
  onSpawn: (e: Entity, kind: string) => void = () => {}
  private bot: Bot | null = null
  private band = 0
  private rest = 0

  constructor(game: Game) {
    this.game = game
    game.system('fixed', Order.fixed.intent + 20, 'brawl', (dt) => {
      if (this.mode === 'watch') this.bot?.step(dt)
      const fallen = !this.standing(this.hero)
      this.rest = fallen || !this.foes.some((e) => this.standing(e)) ? this.rest + dt : 0
      if (this.rest < 3.5) return
      if (fallen) this.start(this.mode)
      else this.send()
    })
  }
  standing(e: Entity) {
    const c = this.game.world.get(e, Combatant)
    return !!c && !c.dead
  }

  start(mode: 'watch' | 'play') {
    const { world } = this.game
    this.mode = mode
    this.band = 0
    for (const e of [this.hero, ...this.foes]) if (world.exists(e)) world.destroy(e)
    const hp = 160
    this.hero = world.spawn(
      at(0, 0, 4.6),
      Player(),
      Motor({ profile: 'hero', yaw: 0 }),
      Combatant({ team: 'heroes', hp, maxHp: hp, poise: 45, maxPoise: 45 }),
      Fighter({ weapons: ['longsword'] }),
    )
    this.onSpawn(this.hero, 'hero')
    this.bot = new Bot(this.game, this.hero, skills.expert, { flasks: 3, seed: 5 })
    this.send()
  }

  /** The next band walks in from the far side of the yard. */
  private send() {
    const ai = this.game.service('ai')
    this.rest = 0
    this.game.service('combat').heal(this.hero, 1000)
    const band = BANDS[this.band++ % BANDS.length]
    this.foes = band.map((kind, i) => {
      const x = (i - (band.length - 1) / 2) * 2.1
      const e = ai.spawn(kind, [x, 0, -8.4 + Math.abs(x) * 0.18], { yaw: Math.PI, squad: `band-${this.band}`, target: this.hero })
      this.onSpawn(e, kind)
      return e
    })
  }
}

const mid = new THREE.Vector3()

/** Looks down on the yard, so everyone's place in it can be read at once. */
class Overlook implements Rig {
  private readonly brawl: Brawl
  private readonly at = new THREE.Vector3(0, 0, 0)
  constructor(brawl: Brawl) {
    this.brawl = brawl
  }
  update(dt: number, out: Pose) {
    const { world, time } = this.brawl.game
    mid.set(0, 0, 0)
    let n = 0
    for (const e of [this.brawl.hero, this.brawl.hero, ...this.brawl.foes]) {
      const p = this.brawl.standing(e) ? world.get(e, Transform)?.viewPosition : null
      if (p) mid.add(p)
      n += p ? 1 : 0
    }
    mid.multiplyScalar(1 / Math.max(1, n))
    this.at.x = damp(this.at.x, mid.x * 0.7, 1.5, dt)
    this.at.z = damp(this.at.z, mid.z * 0.7, 1.5, dt)
    const turn = Math.sin(time.elapsed * 0.07) * 20 * DEG + 14 * DEG
    out.position.set(this.at.x + Math.sin(turn) * 11.5, 8.2, this.at.z + Math.cos(turn) * 11.5)
    lookFrom(out.position, mid.set(this.at.x, 0.5, this.at.z - 0.4), 0, out.quaternion)
    out.fov = 42
  }
}
