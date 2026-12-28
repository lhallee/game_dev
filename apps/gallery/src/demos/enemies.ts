import { aiModule, enemies, enemyById, type Mind } from '@gf/ai'
import '@gf/ai/enemies/samples'
import { aiViewModule } from '@gf/ai/view'
import { animModule } from '@gf/anim'
import { audioModule } from '@gf/audio'
import { Combatant, combatModule } from '@gf/combat'
import { at, clamp, damp, type Entity, type Game, Order, Player, Transform } from '@gf/core'
import { cameraModule, lookFrom, Motor, movementModule, type Pose, playerModule, type Rig } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { procgenModule } from '@gf/procgen'
import { vfxModule } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { combatFx } from './lib/combat-fx.ts'
import { courtyard } from './lib/courtyard.ts'
import { dresser } from './lib/takeover.ts'

const params = new URLSearchParams(location.search)
const still = params.has('shot')

/**
 * `&foe=ridge-wolf&act=pounce,snap` picks who attacks and with what. A
 * screenshot stops the clock `&after=0.1` seconds after the first blow lands,
 * so any later moment shows exactly that one. With `&hit=0` nothing touches
 * the volunteer, and only the attack itself is drawn.
 */
export default demo({
  title: 'Enemies and their attacks',
  about:
    'One enemy shows everything it can do. The mark on the ground is exactly where the blow will land, and its color says what to do about it. Click for the next enemy.',
  techniques: ['melee'],
  shotAt: 5,
  async setup(ctx) {
    const { game, render } = ctx
    await game.use(
      procgenModule(),
      physicsModule(),
      movementModule(),
      cameraModule(),
      playerModule(),
      combatModule({ control: false }),
      vfxModule(),
      animModule(),
    )
    await game.use(aiModule({ seed: 11 }), aiViewModule())
    if (!still) await game.use(audioModule())
    courtyard(ctx, { day: true, height: 34, from: 60, tree: false })
    Object.assign(render.environment.fog, { density: 0.0004, dust: 0.002 })

    const cast = dresser(game)
    const show = new Show(game)
    show.onHero = (e) => cast.add(e, 'swordsman')
    show.onFoe = (e, kind) => cast.add(e, enemyById(kind).look)
    combatFx(ctx, { palette: (e) => (e === show.hero ? 'hero-steel' : 'threat'), bodies: () => cast.list, fade: 0 })
    const acts = params.get('act')?.split(',')
    show.start(params.get('foe') ?? 'ridge-wolf', acts)
    const cam = game.service('camera')
    cam.use(new SideRig(show), { seconds: 0 })
    cam.snap()

    if (params.get('hit') === '0') {
      const { strikes } = game.service('ai')
      // Only for the step in which it lands. Nobody attacks what can't be hurt.
      game.system('fixed', Order.fixed.contact - 50, 'untouchable', () => {
        const c = game.world.get(show.hero, Combatant)
        if (c) c.protected = strikes.active.some(({ telegraph: t }) => t.phase === 'live' || t.time > t.seconds - 0.04)
      })
    }
    if (still) {
      const after = Number(params.get('after') ?? 0.1)
      const off = game.events.on('ai:land', (t) => {
        if (t.source !== show.foe) return
        off()
        game.timeline.after(after, () => game.time.pause('shown'))
      })
      return
    }
    const canvas = render.renderer.domElement as HTMLCanvasElement
    const kinds = [...enemies.values()].filter((d) => d.attacks.length > 0).map((d) => d.id)
    canvas.addEventListener('click', () => show.start(kinds[(kinds.indexOf(show.kind) + 1) % kinds.length]))
  },
})

/** Puts one enemy in front of a patient volunteer and lets it try everything it knows. */
class Show {
  readonly game: Game
  kind = ''
  hero: Entity = -1
  foe: Entity = -1
  /** Meters between the two when the present attack began. */
  apart = 4
  onHero: (e: Entity) => void = () => {}
  onFoe: (e: Entity, kind: string) => void = () => {}
  private readonly caption = document.createElement('div')

  constructor(game: Game) {
    this.game = game
    this.caption.style.cssText =
      'position:absolute;left:0;right:0;bottom:26px;text-align:center;font:600 15px/1.35 system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000c,0 0 10px #0007'
    document.getElementById('ui')?.append(this.caption)
  }

  start(kind: string, acts?: string[]) {
    const { game } = this
    const { world } = game
    const def = enemyById(kind)
    this.kind = kind
    for (const m of [...game.service('ai').minds]) if (m.entity !== this.hero) world.destroy(m.entity)
    if (!world.exists(this.hero)) {
      const hp = 1e7
      this.hero = world.spawn(
        at(0, 0, 2),
        Player(),
        Motor({ profile: 'hero' }),
        Combatant({ team: 'heroes', hp, maxHp: hp, poise: 60, maxPoise: 60 }),
      )
      this.onHero(this.hero)
    }
    const list = (acts ?? def.attacks.map((a) => a.id)).map((id) => {
      const a = def.attacks.find((x) => x.id === id)
      if (!a) throw new Error(`${def.name} has no attack "${id}". It knows: ${def.attacks.map((x) => x.id).join(', ')}`)
      return a
    })
    const first = list[0]
    this.foe = game.service('ai').spawn(def, this.spot(def, first), { yaw: Math.PI, target: this.hero })
    this.onFoe(this.foe, kind)
    const body = world.get(this.foe, Combatant)
    // Nothing may cut the list short.
    if (body) Object.assign(body, { hp: 1e7, maxHp: 1e7, poise: 1e6, maxPoise: 1e6 })
    const me = game.service('ai').minds.find((m) => m.entity === this.foe) as Mind
    const run = this
    me.play(
      'show',
      function* () {
        for (;;)
          for (const a of list) {
            run.place(def, a)
            run.caption.textContent = `${def.name}: ${a.id.replaceAll('-', ' ')}`
            yield 0.35
            yield* me.attack(a.id)
            yield 0.8
          }
      },
      9,
    )
  }

  /** Where it stands for an attack: in the middle of the range it would pick it at. */
  private spot(def: { radius: number }, a: { range: readonly [number, number] }): [number, number, number] {
    this.apart = clamp((a.range[0] + a.range[1]) / 2, 0.4, 8) + def.radius + 0.35
    return [0, 0, -this.apart / 2]
  }
  private place(def: { radius: number }, a: { range: readonly [number, number] }) {
    const movement = this.game.service('movement')
    const [x, y, z] = this.spot(def, a)
    movement.place(this.foe, x, y, z, Math.PI)
    movement.place(this.hero, 0, 0, this.apart / 2, 0)
  }
}

const mid = new THREE.Vector3()

/** Stands beside the two, near enough to read the pose and far enough to see where it lands. It goes along with a leap or a charge. */
class SideRig implements Rig {
  private readonly show: Show
  private far = 0
  private z = 0
  constructor(show: Show) {
    this.show = show
  }
  update(dt: number, out: Pose) {
    const { show } = this
    const { world } = show.game
    const tall = world.get(show.foe, Motor)?.bodyHeight ?? 1.7
    const foe = world.get(show.foe, Transform)?.viewPosition.z ?? -2
    const hero = world.get(show.hero, Transform)?.viewPosition.z ?? 2
    const far = 3 + clamp(Math.abs(hero - foe), 1.5, 9) * 0.5 + tall * 0.35
    const z = (hero + foe) / 2
    const cut = this.far === 0 || still
    this.far = cut ? far : damp(this.far, far, 3, dt)
    this.z = cut ? z : damp(this.z, z, 5, dt)
    out.position.set(this.far * 0.72, 1.35 + tall * 0.28 + this.far * 0.09, this.z + this.far * 0.74)
    lookFrom(out.position, mid.set(0, 0.45 + tall * 0.24, this.z), 0, out.quaternion)
    out.fov = 44
  }
}
