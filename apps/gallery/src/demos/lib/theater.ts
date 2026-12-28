/** A valley to cast spells in: a lake, a wood, an old tower, and someone to aim at. */
import { Combatant, combatModule, Fighter } from '@gf/combat'
import { at, clamp, type Entity, hash01, lerp, Player, smoothstep, Transform } from '@gf/core'
import { Caster, type Magic, magicModule, type SpellDef, waiveCosts } from '@gf/magic'
import { spellbook } from '@gf/magic/book/index'
import { cameraModule, Motor, movementModule, playerModule } from '@gf/movement'
import { Breakable, destructionModule, Layer, physicsModule, type Structure, towerPlan } from '@gf/physics'
import { procgenModule } from '@gf/procgen'
import { Flora } from '@gf/procgen/flora/index'
import { noiseAt, noiseAtCpu, type RenderService, SurfaceMaterial } from '@gf/render'
import { float, mix, positionWorld, smoothstep as smoothNode, vec3 } from '@gf/render/tsl'
import { destructionViewModule, type VfxService, vfxModule } from '@gf/vfx'
import { DRY, GROUND_KINDS, type LandSource, type LandTile, landModule } from '@gf/world'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'
import { Mage } from './mage.ts'
import { color } from './props.ts'
import { ripples } from './water.ts'

/** Where things are, for pages that aim at them. */
export const PLACES = {
  tower: { x: -7, z: -36 },
  lake: { x: 38, z: -16 },
  wood: { x: -31, z: -12 },
}
export const WATER = 0

const wander = (x: number, z: number, size: number, seed: number) =>
  noiseAtCpu(x / size / 4 + seed * 0.173, z / size / 4 + seed * 0.291, 0) * 2 - 1

export function groundHeight(x: number, z: number): number {
  const far = Math.hypot(x, z)
  let h = 1.15 + wander(x, z, 7, 1) * 0.16
  // The lake fills an uneven bowl.
  const lx = (x - PLACES.lake.x) / 1.2
  const lz = z - PLACES.lake.z
  const shore = Math.hypot(lx, lz) + wander(x, z, 16, 4) * 5
  h -= smoothstep(27, 13, shore) * 6
  // The tower stands on a knoll.
  h += smoothstep(17, 6, Math.hypot(x - PLACES.tower.x, z - PLACES.tower.z)) * 2.3
  // Hills close the valley in, and mountains stand behind them.
  const hills = smoothstep(52, 240, far)
  h += hills * hills * (26 + wander(x, z, 70, 2) * 34)
  const north = smoothstep(0.35, -0.75, z / Math.max(1, far))
  h +=
    smoothstep(320, 2600, far) * (180 + north * 620) * (0.55 + Math.abs(wander(x, z, 620, 6)) * 1.3 + Math.abs(wander(x, z, 170, 8)) * 0.35)
  return h
}

const kind = (k: (typeof GROUND_KINDS)[number]) => GROUND_KINDS.indexOf(k)
const source: LandSource = {
  frame: null,
  planetRadius: 6_371_000,
  async tile(x, z, size, cells) {
    const n = cells + 1
    const t: LandTile = {
      x,
      z,
      size,
      cells,
      heights: new Float32Array(n * n),
      water: new Float32Array(n * n),
      kinds: new Uint8Array(n * n),
      trees: new Uint8Array(n * n),
      moisture: new Uint8Array(n * n),
    }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = j * n + i
        const wx = x + (i / cells) * size
        const wz = z + (j / cells) * size
        const h = groundHeight(wx, wz)
        t.heights[k] = h
        const near = Math.hypot(wx - PLACES.lake.x, wz - PLACES.lake.z) < 60
        t.water[k] = near && h < WATER + 1.5 ? WATER : DRY
        const wood = smoothstep(17, 9, Math.hypot((wx - PLACES.wood.x) / 1.1, (wz - PLACES.wood.z) / 1.9))
        const patch = wander(wx, wz, 5, 12)
        t.kinds[k] =
          near && h < WATER + 0.32
            ? kind(h < WATER - 1 ? 'mud' : 'pebbles')
            : wood > 0.5
              ? kind('forest')
              : h > 420
                ? kind('rock')
                : patch > 0.52
                  ? kind('dirt')
                  : patch > 0.1
                    ? kind('meadow')
                    : kind('grass')
        t.trees[k] = Math.hypot(wx, wz) > 150 && h < 330 ? 150 : 0
        t.moisture[k] = 90
      }
    return t
  },
  async features() {
    return []
  },
}

export interface TheaterOptions {
  hour?: number
  bias?: number
  /** Where each practice target stands. */
  targets?: [x: number, z: number][]
  /** Where the caster stands, and which way they face, in radians. */
  caster?: [x: number, z: number, yaw: number]
  tower?: boolean
  wood?: boolean
  /** Use the full land with its forest and grass. Without it the hills are one plain mesh, which draws many times faster. */
  land?: boolean
  /** Spells to have besides the default book. */
  spells?: SpellDef[]
  /** Put a person in the caster's shoes, with a camera that follows. */
  play?: boolean
}

export interface Theater {
  magic: Magic
  vfx: VfxService
  hero: Entity
  mage: Mage
  targets: Entity[]
  tower: Structure | null
  /** Set the targets that were beaten back on their feet. */
  raise(): void
  /** Put everything back where it was: ground, tower, targets, and caster. */
  reset(caster?: [x: number, z: number, yaw: number]): void
}

export const TARGETS: [number, number][] = [
  [-3, -12],
  [0.5, -14.5],
  [3.6, -12.4],
  [6.4, -16],
  [-6, -16.5],
  [1.8, -19],
]

export async function theater({ game, render }: DemoContext, o: TheaterOptions = {}): Promise<Theater> {
  const full = o.land !== false
  await game.use(
    procgenModule({ resolution: full ? 1024 : 256 }),
    physicsModule(),
    destructionModule(),
    movementModule(),
    combatModule({ control: false, feel: false }),
  )
  if (o.play) await game.use(cameraModule(), playerModule())
  if (full) await game.use(landModule({ source, palette: 'autumn', viewDistance: 9000 }))
  await game.use(
    vfxModule(),
    magicModule({
      spells: [...spellbook, ...(o.spells ?? [])],
      ...(!full && {
        ground: (x, z) => ({ height: groundHeight(x, z), fuel: 0.66, water: groundHeight(x, z) < WATER, waterLevel: WATER }),
      }),
    }),
    destructionViewModule(),
  )
  const land = game.maybe('land')
  if (land) {
    // Land stays solid only around players and tracked places. Nobody plays here while a bot casts.
    land.track(new THREE.Vector3(), 80)
    await land.load(0, 0, 80)
  } else plainGround(game, render)
  const magic = game.service('magic')
  waiveCosts(magic, o.spells ?? [])
  const env = render.environment
  env.setTimeOfDay(o.hour ?? 19.35)
  Object.assign(env.clouds, { cover: 0.42, cirrus: 0.8 })
  Object.assign(env.fog, { density: 0.0022, height: 30 })
  env.exposureBias = o.bias ?? -0.35
  env.rebuildSky()

  if (!full) lake(render, game.service('vfx'))
  if (o.wood !== false) wood(render)

  let home = o.caster ?? [0, 9, 0]
  const [cx, cz, yaw] = home
  const hero = game.world.spawn(
    at(cx, groundHeight(cx, cz), cz, yaw),
    Motor({ yaw }),
    Combatant({ team: 'heroes', hp: 400, maxHp: 400 }),
    Fighter({ weapons: ['staff'] }),
    Caster({ spells: [...magic.book.keys()], mana: 1000, maxMana: 1000, regen: 200 }),
  )
  if (o.play) game.world.add(hero, Player())
  const mage = new Mage(game, render, magic, hero, 'scholar')
  const tip = new THREE.Vector3()
  magic.handOf = (e: Entity, out: THREE.Vector3) => (e === hero ? out.copy(tip) : null)
  magic.modelOf = (e: Entity) => (e === hero ? mage.object : null)

  const stands = o.targets ?? TARGETS
  const raise = (i: number) => {
    const [x, z] = stands[i]
    return game.world.spawn(
      at(x, groundHeight(x, z), z, Math.PI + (hash01(i, 3) - 0.5)),
      Motor({ yaw: Math.PI + (hash01(i, 3) - 0.5) }),
      Combatant({ team: 'targets', hp: 260, maxHp: 260, poise: 40, maxPoise: 40 }),
    )
  }
  const targets = stands.map((_, i) => raise(i))
  const dolls = targets.map((_, i) => doll(i))
  for (const d of dolls) render.add(d)

  let tower: Structure | null = null
  if (o.tower !== false) {
    const { x, z } = PLACES.tower
    const e = game.world.spawn(
      at(x, groundHeight(x, z) - 0.1, z, 0.5),
      Breakable({ plan: towerPlan({ radius: 3.2, height: 14, top: 'roof', seed: 4 }), id: 'tower', seed: 3 }),
    )
    game.advance(1 / 60)
    tower = game.world.need(e, Breakable).structure
  }

  const lean = new THREE.Vector3()
  const place = (e: Entity, m: THREE.Object3D) => {
    const t = game.world.exists(e) ? game.world.get(e, Transform) : undefined
    m.visible = !!t
    if (!t) return
    const body = game.world.get(e, Motor)
    m.position.copy(t.viewPosition as THREE.Vector3)
    // Thrown bodies tumble, pushed ones lean, and beaten ones lie down.
    const v = body?.velocity ?? lean.set(0, 0, 0)
    const air = body && !body.grounded
    const down = game.world.get(e, Combatant)?.dead ? 1.45 : 0
    m.userData.tilt ??= { x: 0, z: 0 }
    const { tilt } = m.userData
    tilt.x = air ? tilt.x + v.z * 0.004 : lerp(tilt.x, clamp(v.z * 0.05, -0.5, 0.5) - down, 0.12)
    tilt.z = air ? tilt.z - v.x * 0.004 : lerp(tilt.z, clamp(-v.x * 0.05, -0.5, 0.5), 0.12)
    m.rotation.set(tilt.x, body?.yaw ?? 0, tilt.z, 'YXZ')
  }
  const show = (dt: number) => {
    mage.update(dt)
    mage.tip(tip)
    for (const [i, e] of targets.entries()) place(e, dolls[i])
  }
  game.system('update', 205, 'theater:figures', show)
  show(0)
  if (land) await land.settled()

  return {
    magic,
    vfx: game.service('vfx'),
    hero,
    mage,
    targets,
    tower,
    raise() {
      targets.forEach((e, i) => {
        if (game.world.exists(e) && !game.world.get(e, Combatant)?.dead) return
        if (game.world.exists(e)) game.world.destroy(e)
        targets[i] = raise(i)
      })
    },
    reset(caster) {
      home = caster ?? home
      magic.clear()
      magic.memory.reset()
      game.service('vfx').clear()
      const destruction = game.service('destruction')
      // Stones about to be crushed don't survive a reset. Starting a repair calls them off, and the reset ends the repair.
      if (tower) destruction.repair(tower, { seconds: 1 })
      destruction.reset()
      const [x, z, turn] = home
      const t = game.world.need(hero, Transform)
      t.position.set(x, groundHeight(x, z), z)
      const m = game.world.need(hero, Motor)
      m.velocity.set(0, 0, 0)
      m.yaw = turn
      Object.assign(game.world.need(hero, Combatant), { hp: 400, dead: false })
      const c = game.world.need(hero, Caster)
      c.mana = c.maxMana
      c.cooldowns.clear()
      targets.forEach((e, i) => {
        if (game.world.exists(e)) game.world.destroy(e)
        targets[i] = raise(i)
        dolls[i].userData.tilt = { x: 0, z: 0 }
      })
    },
  }
}

/** The same hills as one mesh. It shows what spells leave on the ground, but can't be dug into. */
function plainGround(game: DemoContext['game'], render: RenderService) {
  const n = 260
  const g = new THREE.PlaneGeometry(2, 2, n, n).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  // Half of it is even cells of about a meter, or marks on the ground would sink into it. The rest stretches to the mountains.
  const far = (u: number) => {
    const a = Math.abs(u)
    return Math.sign(u) * (a < 0.5 ? a * 150 : 75 + ((a - 0.5) * 2) ** 2.4 * 5125)
  }
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [far(p.getX(i)), far(p.getZ(i))]
    p.setXYZ(i, x, groundHeight(x, z), z)
  }
  g.computeVertexNormals()
  const m = new SurfaceMaterial({ roughness: 0.95, traits: { rim: 0, wrap: 0.15 } })
  const s = render.ground.sample()
  const here = positionWorld.xz
  const broad = noiseAt(here.div(60)).x
  const fine = noiseAt(here.div(5)).y.toVar()
  const blades = noiseAt(here.div(1.1)).x.toVar()
  const grass = mix(color('#36501f'), color('#77703a'), smoothNode(0.35, 0.7, broad.mul(0.6).add(fine.mul(0.4)))).mul(
    blades.mul(0.8).add(0.6),
  )
  const rock = mix(color('#6d6a66'), color('#454449'), fine)
  const lush = mix(color('#2f6b22'), color('#8cc04a'), blades)
  const rough = fine.sub(0.5)
  let c = mix(grass, rock, smoothNode(0.25, 0.5, positionWorld.y.sub(150).div(400).add(rough.mul(0.3))))
  c = mix(c, lush, s.growth.clamp(0, 1).mul(0.85))
  c = c.mul(s.wet.mul(-0.55).add(1))
  c = mix(c, color('#141012').mul(fine.mul(0.9).add(0.5)), smoothNode(0.12, 0.55, s.char.add(rough.mul(0.3).mul(s.char.min(0.5).mul(2)))))
  const ice = smoothNode(0.15, 0.55, s.frost.add(rough.mul(0.4).mul(s.frost.min(0.5).mul(2))))
  c = mix(c, mix(color('#8fb8cf'), color('#eaf5fb'), blades), ice)
  m.colorNode = c
  m.roughnessNode = mix(mix(float(0.95), float(0.22), s.wet.clamp(0, 1)), float(0.4), ice)
  m.emissiveNode = vec3(1, 0.24, 0.03).mul(
    s.heat
      .clamp(0, 1)
      .mul(smoothNode(0.45, 0.8, noiseAt(here.div(0.8)).z.add(s.heat.mul(0.2))))
      // As bright on screen at dusk as at noon, and darker than the flames above it.
      .mul(1.5)
      .mul(game.service('vfx').gpu?.shade.display ?? 1),
  )
  const mesh = new THREE.Mesh(g, m)
  mesh.receiveShadow = mesh.castShadow = true
  render.add(mesh)

  const [cells, size] = [150, 300]
  const heights = new Float32Array((cells + 1) ** 2)
  for (let j = 0; j <= cells; j++)
    for (let i = 0; i <= cells; i++) heights[j * (cells + 1) + i] = groundHeight((i / cells - 0.5) * size, (j / cells - 0.5) * size)
  game
    .service('physics')
    .addStatic({ kind: 'heightfield', cells, size, heights }, new THREE.Vector3(), null, { layer: Layer.terrain, surface: 'grass' })
}

/** A practice figure: straw on a post, in a tin hat. */
function doll(seed: number): THREE.Group {
  const g = new THREE.Group()
  const straw = new SurfaceMaterial({ color: '#c79a52', roughness: 1, traits: { rim: 0.8, wrap: 0.3 } })
  const cloth = new SurfaceMaterial({ color: ['#3f5870', '#6d3b34', '#59613a'][seed % 3], roughness: 0.95, traits: { rim: 0.8 } })
  const wood = new SurfaceMaterial({ color: '#5b4331', roughness: 0.95, traits: { rim: 0.4 } })
  const tin = new SurfaceMaterial({ color: '#8f98a3', roughness: 0.35, metalness: 0.9, traits: { rim: 0.6 } })
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, y: number, x = 0, z = 0) => {
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    mesh.castShadow = mesh.receiveShadow = true
    g.add(mesh)
    return mesh
  }
  add(new THREE.CylinderGeometry(0.05, 0.06, 1.1, 8), wood, 0.5)
  add(new THREE.CapsuleGeometry(0.22, 0.42, 6, 16), cloth, 1.12)
  add(new THREE.SphereGeometry(0.17, 20, 16), straw, 1.62)
  add(new THREE.ConeGeometry(0.3, 0.16, 20), tin, 1.8)
  const arms = add(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 8), wood, 1.32)
  arms.rotation.z = Math.PI / 2
  for (const s of [-1, 1]) {
    const cuff = add(new THREE.ConeGeometry(0.09, 0.26, 10), straw, 1.32, s * 0.62)
    cuff.rotation.z = (s * Math.PI) / 2
  }
  add(new THREE.ConeGeometry(0.3, 0.42, 16, 1, true), cloth, 0.82)
  return g
}

/** The lake: dark and rippling, and ice wherever frost has settled on it. */
function lake(render: RenderService, vfx: VfxService) {
  const m = new SurfaceMaterial({ roughness: 0.05, traits: { rim: 0 } })
  const s = render.ground.sample()
  const at = positionWorld.xz
  const broad = noiseAt(at.div(19)).x
  const ragged = noiseAt(at.div(5)).y.sub(0.5).mul(0.5)
  const ice = smoothNode(0.18, 0.42, s.frost.add(ragged.mul(s.frost.mul(2).min(1)))).toVar()
  // Cracks run between plates, and air trapped below shows as white blooms.
  const seam = (scale: number, ch: 'x' | 'y') => smoothNode(0.035, 0.0, noiseAt(at.div(scale))[ch].sub(0.5).abs())
  const cracks = seam(23, 'x').mul(0.75).add(seam(9, 'y').mul(0.45)).clamp(0, 1)
  const bloom = smoothNode(0.55, 0.8, noiseAt(at.div(6.5)).z).mul(0.5)
  const frozen = mix(color('#2f7f9c'), color('#cfeaf5'), cracks.add(bloom).add(broad.mul(0.35)).clamp(0, 1))
  m.colorNode = mix(color('#0b2a33'), frozen, ice)
  m.roughnessNode = mix(float(0.05), noiseAt(at.div(3)).x.mul(0.25).add(0.14), ice)
  const wave = ripples(render.environment, 1.1, 0.05)
  const still = ripples(render.environment, 5, 0.03)
  m.normalNode = mix(wave, still, ice.mul(0.92)).normalize()
  // A little light held in the ice, the same at any hour.
  m.emissiveNode = vec3(0.05, 0.2, 0.28)
    .mul(ice)
    .mul(cracks.mul(0.7).add(0.12))
    .mul(vfx.gpu?.shade.display ?? 1)
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(48, 64).rotateX(-Math.PI / 2), m)
  mesh.position.set(PLACES.lake.x, WATER, PLACES.lake.z)
  mesh.receiveShadow = true
  render.add(mesh)
  m.traits.mirror = render.addMirror(mesh, { resolution: 0.4 })
}

function wood(render: RenderService) {
  const flora = new Flora(render)
  const kinds = [
    flora.make('spruce', { seed: 1 }),
    flora.make('spruce', { seed: 2, age: 0.7 }),
    flora.make('birch', { seed: 3, season: 'autumn' }),
    flora.make('oak', { seed: 4, season: 'autumn', age: 0.7 }),
  ]
  const spots: [number, number][] = []
  for (let i = 0; i < 46; i++) {
    const a = hash01(i, 1) * Math.PI * 2
    const r = Math.sqrt(hash01(i, 2))
    spots.push([PLACES.wood.x + Math.cos(a) * r * 12, PLACES.wood.z + Math.sin(a) * r * 24])
  }
  for (let i = 0; i < 26; i++) {
    const a = lerp(-2.75, -0.42, i / 25) + (hash01(i, 5) - 0.5) * 0.08
    const r = lerp(56, 92, hash01(i, 6))
    spots.push([Math.cos(a) * r, Math.sin(a) * r])
  }
  spots.push([-15, -27], [-17.5, -31], [3.5, -43], [7, -40], [-19, 6], [-22, 2], [13, -48])
  spots.forEach(([x, z], i) => {
    const h = groundHeight(x, z)
    if (h < WATER + 0.6 || Math.hypot(x - PLACES.tower.x, z - PLACES.tower.z) < 6) return
    const p = kinds[Math.floor(hash01(i, 7) * kinds.length)]
    const m = p.mesh(Math.min(Math.hypot(x, z) > 45 ? 2 : 1, p.lods.length - 1))
    m.position.set(x, h - 0.1, z)
    m.rotation.y = hash01(i, 8) * 6.28
    m.scale.setScalar(lerp(0.75, 1.15, hash01(i, 9)))
    render.add(m)
  })
}
