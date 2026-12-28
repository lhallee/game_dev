import { audioModule } from '@gf/audio'
import { combatModule, Fighter } from '@gf/combat'
import { clamp, DEG, damp, type Entity, hypot, Order } from '@gf/core'
import { type CameraService, cameraModule, lookFrom, movementModule, type Pose, playerModule, type Rig } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { procgenModule } from '@gf/procgen'
import { vfxModule } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { Bout, WEAPONS } from './lib/bout.ts'
import { combatFx } from './lib/combat-fx.ts'
import { courtyard, YARD } from './lib/courtyard.ts'
import { type CastName, duelists } from './lib/duelist.ts'
import { FightHud } from './lib/fight-hud.ts'

const params = new URLSearchParams(location.search)
const still = params.has('shot')

export default demo({
  title: 'Melee combat',
  about:
    'One against three. Watch the scripted bout with every frame laid out below it, then click to fight them yourself with any of eight weapons.',
  techniques: ['melee'],
  shotAt: 1.18,
  async setup(ctx) {
    const { game, render } = ctx
    await game.use(procgenModule(), physicsModule(), movementModule(), cameraModule(), playerModule(), combatModule(), vfxModule())
    // Nobody hears a screenshot.
    if (!still) await game.use(audioModule())
    courtyard(ctx)

    const bout = new Bout(game)
    const cast = duelists(ctx)
    bout.onSpawn = (e, foe) => void cast.add(e, (foe?.who ?? 'swordsman') as CastName, foe ? 'heavy' : 'plain')
    combatFx(ctx, { palette: (e) => (e === bout.hero ? 'hero-steel' : 'threat'), bodies: () => cast.list })
    /** Who the hero is busy with: whoever the script says, or the nearest one alive. */
    const focus = (): Entity | null => {
      const told = bout.director?.focus ?? (bout.alive(bout.hero) ? game.world.need(bout.hero, Fighter).attack?.target : null) ?? null
      if (told !== null && game.world.exists(told)) return told
      let best: Entity | null = null
      let near = 1e9
      for (const f of bout.foes)
        if (bout.alive(f.entity) && bout.alive(bout.hero)) {
          const d = bout.gap(bout.hero, f.entity)
          if (d < near) [best, near] = [f.entity, d]
        }
      return best
    }
    const hud = new FightHud(game, render, document.getElementById('ui') as HTMLElement, {
      hero: () => bout.hero,
      foes: () => bout.foes.map((f) => ({ entity: f.entity, name: f.kind.who })),
      focus,
    })
    game.system('update', Order.update.ui, 'fight-hud', () => {
      hud.update(game.time.realDt)
      hud.say(bout.director?.caption ?? '')
    })

    const cam = game.service('camera')
    const film = new FilmRig(bout, focus)
    const { fight, watch } = controls(ctx.render.renderer.domElement as HTMLCanvasElement, bout, cam, film, hud)
    if (params.has('play')) fight(0)
    else watch(0)
    cam.snap()
  },
})

/** Which side of the yard the bout is filmed from: 0 is the south end, and this looks west at the open arches. */
const FACING = 1.7
const mid = new THREE.Vector3()
const eye = new THREE.Vector3()

/** Frames the hero and whoever they fight from the side, like a fight choreographer would, looking into the moonlight. */
class FilmRig implements Rig {
  private readonly bout: Bout
  private readonly focus: () => Entity | null
  private readonly at = new THREE.Vector3()
  private yaw = FACING
  private distance = 4.6
  private fresh = true
  constructor(bout: Bout, focus: () => Entity | null) {
    this.bout = bout
    this.focus = focus
  }
  enter() {
    this.fresh = true
  }
  update(dt: number, out: Pose) {
    const { bout } = this
    if (!bout.game.world.exists(bout.hero)) return
    const h = bout.part(bout.hero).at
    const foe = this.focus()
    const f = foe === null ? h : bout.part(foe).at
    const [dx, dz] = [f.x - h.x, f.z - h.z]
    const apart = Math.min(6, hypot(dx, dz))
    const [low, high] = [Math.min(h.y, f.y), Math.max(h.y, f.y)]
    mid.set(h.x + dx * 0.46, low * 0.45 + high * 0.6 + 0.86, h.z + dz * 0.46)
    // Square to the line between them, but never far from the side with the best light.
    let square = Math.atan2(-dz, dx) - FACING
    square = Math.atan2(Math.sin(square), Math.cos(square))
    if (square > Math.PI / 2) square -= Math.PI
    if (square < -Math.PI / 2) square += Math.PI
    const yaw = apart < 0.6 ? this.yaw : FACING + clamp(square * 0.8, -0.75, 0.8)
    // Farther back when someone is in the air, so nobody's head leaves the picture.
    const distance = clamp(3.1 + apart * 0.66 + (high - low) * 0.5 + Math.min(high, 3) * 0.45, 3.9, 8)
    const snap = this.fresh
    this.fresh = false
    this.yaw = snap ? yaw : damp(this.yaw, yaw, 1.7, dt)
    this.distance = snap ? distance : damp(this.distance, distance, 2.6, dt)
    this.at.x = snap ? mid.x : damp(this.at.x, mid.x, 5.5, dt)
    this.at.y = snap ? mid.y : damp(this.at.y, mid.y, 11, dt)
    this.at.z = snap ? mid.z : damp(this.at.z, mid.z, 5.5, dt)
    eye.set(Math.sin(this.yaw), 0.1, Math.cos(this.yaw)).multiplyScalar(this.distance).add(this.at)
    const wall = YARD - 0.7
    out.position.set(clamp(eye.x, -wall, wall), Math.max(0.45, eye.y), clamp(eye.z, -wall, wall))
    lookFrom(out.position, this.at, 0, out.quaternion)
    out.fov = 40
  }
}

const CONTROLS = [
  ['Left mouse', 'Light attack, hold for more'],
  ['F', 'Heavy attack, hold to charge'],
  ['Right mouse', 'Guard. Raise it just in time to parry'],
  ['Alt or X', 'Dodge. At the last moment, time slows'],
  ['WASD', 'Move'],
  ['Shift', 'Sprint'],
  ['Ctrl or C', 'Slide'],
  ['Space', 'Jump'],
  ['Tab', 'Lock on'],
  ['1 to 8', 'Change weapon'],
  ['R', 'Start over'],
  ['B', 'Watch the bout'],
]

/** Hand the sword to whoever is at the keyboard, and take it back on request. */
function controls(canvas: HTMLCanvasElement, bout: Bout, cam: CameraService, film: Rig, hud: FightHud) {
  const { game } = bout
  const input = game.attachInput(canvas)
  // The gallery turns the view by dragging. Here the mouse aims and attacks instead.
  for (const kind of ['pointermove', 'wheel']) canvas.addEventListener(kind, (e) => e.stopImmediatePropagation())
  const help = (playing: boolean) =>
    hud.help(
      playing
        ? CONTROLS.map(
            ([k, what]) => `<div>${what} <b style="display:inline-block;min-width:88px;margin-left:10px;text-align:left">${k}</b></div>`,
          ).join('')
        : '<div style="font-size:18px;font-weight:600">Click to fight</div>',
    )
  /** Both take the seconds to spend moving the camera over. */
  const fight = (seconds = 0.7) => {
    bout.reset('play')
    cam.face(0, -8 * DEG)
    cam.use(cam.follow, { seconds })
    help(true)
  }
  const watch = (seconds = 0.7) => {
    bout.reset('show')
    cam.use(film, { seconds })
    help(false)
  }
  canvas.addEventListener('mousedown', () => {
    if (bout.director) fight()
    input.lockPointer()
  })
  window.addEventListener('gamepadconnected', () => bout.director && fight())
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyB') watch()
    if (bout.director) return
    if (e.code === 'KeyR') bout.reset('play')
    const n = Number(e.code.replace('Digit', '')) - 1
    if (n >= 0 && n < WEAPONS.length) bout.combat.switchWeapon(bout.hero, n)
  })
  return { fight, watch }
}
