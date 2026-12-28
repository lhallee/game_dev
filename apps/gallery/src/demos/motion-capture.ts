import { type Clip, looks, type Performer, type Playing, perform, Recording, type Travel } from '@gf/anim'
import { DEG, Order } from '@gf/core'
import { procgenModule } from '@gf/procgen'
import { SurfaceMaterial } from '@gf/render'
import { abs, fract, fwidth, length, mix, positionLocal, smoothstep, vec3 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { type DemoContext, demo } from '../demo.ts'
import { Bones, Prints, sampleFile, slip, stands } from './lib/anim-capture.ts'
import { panel } from './lib/anim-panel.ts'
import { showroom } from './lib/showroom.ts'

const query = new URLSearchParams(location.search)
/** Which way a recording that goes straight ahead comes toward us. */
const YAW = 203 * DEG
/** Meters that the skeleton and the character stand from the middle. */
const APART = 0.71
const Y = new THREE.Vector3(0, 1, 0)

interface Shown {
  name: string
  recording: Recording
  bones: Bones
  /** With its feet held, which tells when they stand. */
  clean: Clip
  /** As the switches say. */
  clip: Clip
  playing: Playing | null
}

export default demo({
  title: 'Motion capture',
  about: 'A recording of one body, fitted to a character with other proportions, without its sliding feet and its tremble.',
  techniques: ['motion-capture'],
  shotAt: 4.15,
  async setup(ctx) {
    const { game, render, look, target } = ctx
    await game.use(procgenModule())
    const room = studio(ctx)
    // The words are on the left, so the two of them stand on the right.
    look([-0.84, 1.45, 5.6], [-0.84, 1.02, 0], 27)

    let who = query.get('who') ?? 'hunter'
    let feet = !query.has('raw')
    let calm = !query.has('raw')
    let body = dress(who)
    let shown: Shown
    let time = 0
    const prints = new Prints()
    render.add(prints.object)

    const says = () =>
      feet && calm
        ? 'Left, a recording as it came: somebody taller, with other bones. Right, our character does the same. Feet stay where they stand, and the tracker’s tremble is gone.'
        : feet
          ? 'The feet stay where they stand, but the tracker’s tremble still shows in the hands and the head.'
          : calm
            ? 'The tremble is gone, but the feet slide, because other legs take other steps. Every red streak is a foot that moved while it stood.'
            : 'The recording as it came, on a body with other proportions. It trembles, and its feet slide: every red streak is a foot that moved while it stood.'
    const page = panel('Motion capture', says())
    page.readout.style.whiteSpace = 'pre-line'

    /** Read a file and start playing it. */
    const load = (text: string, name: string, note = '') => {
      const recording = new Recording(text)
      const clean = recording.clip({ name: 'clean' })
      shown?.bones.dispose()
      const bones = new Bones(recording)
      bones.object.position.x = -APART
      bones.object.rotation.y = YAW
      render.add(bones.object)
      shown = { name: name + note, recording, bones, clean, clip: clean, playing: null }
      cut()
      again()
    }
    /** Cut the clip anew, as clean as the switches say. */
    const cut = () => {
      const { recording, clean } = shown
      const { take } = recording
      shown.clip = recording.clip({ name: 'take', feet, smooth: calm ? undefined : 0 })
      shown.playing = body.play(shown.clip, { fade: 0, hold: true })
      page.caption(says())
      page.readout.textContent = `${shown.name}\n${take.joints.length} joints, ${Math.round(take.rate)} frames a second, ${take.seconds.toFixed(1)} s. Each step slides ${(slip(shown.clip, clean) * 100).toFixed(1)} cm.`
    }
    const again = () => {
      time = 0
      prints.clear()
      follow.move(place(0, 0, v).sub(follow.at))
      show(0)
      body.teleported()
    }
    const show = (dt: number) => {
      const { clip, clean, bones, playing } = shown
      bones.show(time)
      const { velocity } = body.state
      velocity.copy(body.position).negate()
      place(time, APART, body.position, body.stride)
      velocity.add(body.position).multiplyScalar(dt > 0 ? 1 / dt : 0)
      body.yaw = YAW + clip.travelAt(time, way)[3]
      if (playing) {
        // In step with the skeleton, whatever pace would suit this body.
        playing.speed = 0
        playing.seek(time)
      }
      body.update(dt)
      body.footing.forEach((f, k) => void prints.step(k, f.at, time > 0.05 && stands(clean, time, k)))
      follow.move(
        place(time, 0, v)
          .sub(follow.at)
          .multiplyScalar(1 - 0.5 ** (dt / 0.13)),
      )
      // The floor goes along by whole meters, so its lines stay where they are.
      room.position.set(Math.round(follow.at.x), 0, Math.round(follow.at.z))
    }
    /** Where the clip has gone by a time, `side` meters to the right of the middle. Shorter legs start farther ahead, so that all arrive together. */
    const place = (at: number, side: number, out: THREE.Vector3, stride = 1) => {
      const { clip } = shown
      clip.travelAt(clip.length, way)
      const [x, z] = [way[0] * (1 - stride), way[2] * (1 - stride)]
      clip.travelAt(at, way)
      out.set(way[0] * stride + x, 0, -way[2] * stride - z).applyAxisAngle(Y, YAW)
      out.x += side
      return out
    }
    /** Glides along with them, and takes along the view that the visitor has turned to. */
    const follow = {
      at: new THREE.Vector3(),
      move(by: THREE.Vector3) {
        this.at.add(by)
        target.add(by)
        render.view.position.add(by)
      },
    }

    page.toggle('Hold the feet', feet, (on) => {
      feet = on
      cut()
      prints.clear()
    })
    page.toggle('Take out the tremble', calm, (on) => {
      calm = on
      cut()
    })
    const cast: Record<string, string> = { hunter: 'Hunter', child: 'Child', smith: 'Smith' }
    page.choice(who in cast ? cast : { [who]: who, ...cast }, who, (id) => {
      body.object.removeFromParent()
      body.dispose()
      who = id
      body = dress(who)
      cut()
      again()
    })
    page.choice({ '1': 'Full speed', '0.25': 'Slow' }, '1', (rate) => {
      game.time.baseScale = Number(rate)
    })
    page.row()
    page.file('Drop your own .bvh file here, or choose one', '.bvh', (text, name) => {
      try {
        load(text, name)
      } catch (e) {
        page.caption(`${name} can’t be used. ${(e as Error).message}`)
      }
    })

    /** Somebody to wear the motion. */
    function dress(id: string): Performer {
      const def = looks.get(id)
      if (!def)
        throw new Error(
          `Nobody looks like "${id}". There are: ${[...looks.keys()].join(', ')}. Add a game's own with &with=games/my-game/src/looks.ts`,
        )
      const p = perform(def, { seed: 4 })
      if (!p.play('idle')) throw new Error(`"${id}" has no human body, so it can't move like the person in a recording. Try hunter, child, or smith.`)
      p.express('happy')
      render.add(p.object)
      return p
    }

    // We have no recordings of real people that we may share.
    load(sampleFile(), 'sample.bvh', ', written from our own clips because we have no licensed captures')
    game.system('update', Order.update.anim, 'page', (dt) => {
      time += dt
      if (time > shown.clip.length) again()
      else show(dt)
    })
  },
})

const v = new THREE.Vector3()
const way: Travel = [0, 0, 0, 0]

/** One dark sweep of floor and wall, with a line every meter so that movement over the ground shows. */
function studio(ctx: DemoContext): THREE.Mesh {
  const { render } = ctx
  const profile: THREE.Vector2[] = [new THREE.Vector2(0.001, 0), new THREE.Vector2(4, 0), new THREE.Vector2(9, 0)]
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * 90 * DEG
    profile.push(new THREE.Vector2(9 + 4 * Math.sin(a), 4 - 4 * Math.cos(a)))
  }
  profile.push(new THREE.Vector2(13, 9))
  const m = new SurfaceMaterial({ roughness: 0.88, specularIntensity: 0.35, side: THREE.DoubleSide, traits: { rim: 0 } })
  const p = positionLocal.xz
  const edge = abs(fract(p.add(0.5)).sub(0.5))
  const thin = fwidth(p).mul(1.2)
  const line = smoothstep(thin.add(0.006), vec3(0.006).xy, edge)
  const near = smoothstep(7.5, 2, length(p))
  m.colorNode = mix(vec3(0.021, 0.027, 0.05), vec3(0.09, 0.125, 0.23), line.x.max(line.y).mul(near).mul(0.8))
  const room = new THREE.Mesh(new THREE.LatheGeometry(profile, 72), m)
  room.receiveShadow = true
  render.add(room)

  const { lamp } = showroom(ctx)
  lamp(new THREE.Vector3(-3.2, 2.9, -3.4), '#6fa8ff', 3.2, { reach: 12 })
  lamp(new THREE.Vector3(3.6, 2.6, -3), '#ff9a62', 2.4, { reach: 12 })
  const e = render.environment
  e.setTimeOfDay(14)
  e.sunDirection.set(-0.5, 0.74, 0.62).normalize()
  e.rebuildSky()
  return room
}
