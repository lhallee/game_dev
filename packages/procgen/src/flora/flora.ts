import { hashString, hypot } from '@gf/core'
import {
  type Environment,
  ImpostorBaker,
  placeMesh,
  type RenderService,
  type ScatterLod,
  type ScatterModel,
  type ScatterPart,
} from '@gf/render'
import * as THREE from 'three/webgpu'
import { readyFoliagePage } from './atlas.ts'
import { readyBark } from './bark.ts'
import type { Built, BuiltLeaves, BuiltLod } from './build.ts'
import { buildPlant, type GrowOptions, type PlantBody, plantBody } from './grow.ts'
import { PlantLook } from './look.ts'
import { leafMaterial, looksOf, woodMaterial } from './materials.ts'
import { type PlantSeason, type Species, seasonLook, speciesOf } from './species.ts'
import { type FloraWork, floraWork, workFlora } from './work.ts'

/** A grown plant, ready to scatter or to stand on its own. */
export interface Plant extends PlantBody {
  /** Colors, shared by every plant of this species and season. Change it to change them all. */
  look: PlantLook
  lods: Built['lods']
  center: [number, number, number]
  /**
   * Describe it to a `Scatter`. Trees get a relit picture as their last level;
   * `far: false` leaves that out. `detail` 3 keeps each level for three times
   * as far, for plants the camera cares about.
   */
  model(o?: { far?: boolean; detail?: number }): ScatterModel
  /** One ordinary mesh group, for hero plants and close-ups. */
  mesh(level?: number): THREE.Group
}

/**
 * Grows plants and keeps what they share: materials, looks, and finished models.
 *
 *   const flora = new Flora(render)
 *   render.add(flora.make('oak', { seed: 3, season: 'autumn' }).mesh())
 *   const oak = scatter.model(flora.make('oak', { seed: 3 }).model())
 *
 * `make` works at once and can take a tenth of a second for a big tree. `grow`
 * gives the same plant later, with the heavy work done wherever `work` does it.
 */
export class Flora {
  readonly env: Environment
  /** Photographs trees for the far distance. */
  readonly impostors: ImpostorBaker
  private readonly looks = new Map<string, PlantLook>()
  private readonly guests = new Map<string, PlantLook>()
  private readonly made = new Map<string, Plant>()
  private readonly work: FloraWork

  constructor(render: RenderService, o: { work?: FloraWork } = {}) {
    this.env = render.environment
    this.impostors = new ImpostorBaker(render)
    this.work = o.work ?? floraWork(async (job) => workFlora(job).result)
  }

  /** The colors a species wears in a season. Shared, so editing it repaints every such plant. */
  look(species: string | Species, season: PlantSeason = 'summer', snow = 0): PlantLook {
    const sp = typeof species === 'string' ? speciesOf(species) : species
    const key = `${sp.name}:${season}:${snow}`
    let l = this.looks.get(key)
    if (l) return l
    l = new PlantLook().setBark(sp.bark)
    l.setLeaves(seasonLook(sp, season) ?? sp.seasons.summer)
    l.snow = snow
    // Big things move slowly.
    const slow = Math.sqrt(8 / Math.max(0.5, sp.height[1]))
    l.motion.set(1.5 * slow, 2.6 * Math.min(2, slow), 8, 1)
    this.looks.set(key, l)
    return l
  }

  /** Colors for leaves that aren't the plant's own: bare twigs, ivy, moss. */
  private guest(sp: Species, main: PlantLook, leaves: BuiltLeaves, snow: number): PlantLook {
    if (!leaves.look) return main
    const bark = leaves.look === 'bark'
    const key = `${bark ? sp.name : JSON.stringify(leaves.look)}:${snow}`
    let l = this.guests.get(key)
    if (l) return l
    l = main.clone()
    // Bare twigs take after the bark. They are grayer, whatever the trunk's color, and a winter wood from afar is all twigs.
    const { dark, light } = sp.bark
    l.setLeaves(
      leaves.look === 'bark'
        ? {
            shade: mixColor(dark, '#332e31', 0.5),
            base: mixColor(mixColor(dark, light, 0.35), '#655e60', 0.5),
            light: mixColor(light, '#8a8484', 0.5),
            glow: 0,
          }
        : leaves.look,
    )
    l.twigs = bark
    this.guests.set(key, l)
    return l
  }

  make(species: string | Species, o: GrowOptions = {}): Plant {
    const sp = typeof species === 'string' ? speciesOf(species) : species
    return this.made.get(keyOf(sp, o)) ?? this.finish(sp, o, buildPlant(sp, o))
  }

  /** The same as `make`, without holding up the game. */
  async grow(species: string | Species, o: GrowOptions = {}): Promise<Plant> {
    const sp = typeof species === 'string' ? speciesOf(species) : species
    const key = keyOf(sp, o)
    const ready = this.made.get(key)
    if (ready) return ready
    const built = await this.work.plant(sp, o)
    const pages = new Set(built.lods.flatMap((l) => l.leaves.map((p) => p.page)))
    await Promise.all([
      built.lods.some((l) => l.wood) && readyBark(this.work),
      ...[...pages].map((page) => readyFoliagePage(page, this.work)),
    ])
    return this.made.get(key) ?? this.finish(sp, o, built)
  }

  private finish(sp: Species, o: GrowOptions, built: Built): Plant {
    const key = keyOf(sp, o)
    const season = o.season ?? 'summer'
    const look = this.look(sp, season, o.snow ?? 0)
    const looks = looksOf(this.env)
    for (const l of built.lods) {
      if (l.wood) dress(l.wood, looks.add(look))
      for (const p of l.leaves) dress(p.geometry, looks.add(this.guest(sp, look, p, o.snow ?? 0)))
    }
    const parts = (level: number): ScatterPart[] => {
      const l = built.lods[Math.min(level, built.lods.length - 1)]
      const out: ScatterPart[] = []
      if (l.wood) out.push({ geometry: l.wood, material: woodMaterial(this.env) })
      for (const p of l.leaves) out.push({ geometry: p.geometry, material: leafMaterial(this.env), data: { foliage: p.page } })
      return out
    }
    const size = Math.max(built.height, built.radius)
    const reach = sp.reach ?? 1
    const plant: Plant = {
      ...plantBody(sp, season, built),
      look,
      lods: built.lods,
      center: built.center,
      model: ({ far = true, detail = 1 } = {}) => {
        const small = built.height < 3
        const ends = (small ? [9, 22, 48] : [1.9, 4.4, 10]).map((k) => k * size * detail)
        const lods: ScatterLod[] = built.lods.map((_, i) => ({ parts: parts(i), until: ends[i] * reach }))
        if (far && !small) {
          const e = extent(built.lods[Math.min(1, built.lods.length - 1)])
          // The materials send new colors once a frame. A second tree photographed in the same frame would come out black, for good.
          looks.sync()
          const picture = this.impostors.bake({
            parts: parts(1),
            center: [0, (e.top + e.bottom) / 2, 0],
            half: [e.side, (e.top - e.bottom) / 2],
            sway: sp.wind.lean * built.height * 0.01 * look.motion.w,
            rock: look.motion.x,
            // Twigs stop light instead of passing it on.
            glow: built.lods[0].leaves.every((l) => l.look === 'bark') ? 0 : look.glow,
          })
          lods.push({ parts: [picture], until: size * 85 * reach * detail })
        }
        return {
          name: `${sp.name}:${o.seed ?? 1}`,
          lods,
          shadow: parts(small ? built.lods.length - 1 : 1),
          shadowFar: parts(built.lods.length - 1),
          shadowUntil: small ? size * 16 : size * 13 * reach,
          center: built.center,
          radius: built.radius,
          keep: small ? 0.25 : 1,
        }
      },
      mesh: (level = 0) => {
        const g = new THREE.Group()
        g.name = sp.name
        for (const p of parts(level)) {
          const m = new THREE.Mesh(p.geometry, single(p.material))
          Object.assign(m.userData, p.data)
          m.userData.seed = ((hashString(key) >>> 8) & 1023) / 1023
          m.castShadow = m.receiveShadow = true
          // Cards spread out in the shader, so the box around their centers is too small.
          m.frustumCulled = false
          g.add(m)
        }
        return g
      },
    }
    this.made.set(key, plant)
    return plant
  }
}

const keyOf = (sp: Species, { seed = 1, age = 1, season = 'summer', snow = 0, ivy = 0 }: GrowOptions) =>
  `${sp.name}|${seed}|${age}|${season}|${snow}|${ivy}`

/** Tell every vertex which look it wears. */
function dress(g: THREE.BufferGeometry, look: number) {
  const n = g.getAttribute('position').count
  // Leaves have room beside their other numbers. A device only promises eight vertex buffers, and they are close to that.
  const bits = g.getAttribute('gfBits')
  if (bits) for (let i = 0; i < n; i++) bits.setZ(i, look)
  else g.setAttribute('gfLook', new THREE.BufferAttribute(new Uint32Array(n).fill(look), 1))
}

/** How far a level's geometry really spreads once its leaf cards open. */
function extent(l: BuiltLod): { side: number; top: number; bottom: number } {
  let side = 0.05
  let top = 0.05
  let bottom = 0
  const grow = (x: number, y: number, z: number, by: number) => {
    side = Math.max(side, hypot(x, z) + by)
    top = Math.max(top, y + by)
    bottom = Math.min(bottom, Math.max(y - by, -0.3))
  }
  const w = l.wood?.getAttribute('position')
  if (w) for (let i = 0; i < w.count; i++) grow(w.getX(i), w.getY(i), w.getZ(i), 0)
  for (const { geometry } of l.leaves) {
    const p = geometry.getAttribute('position')
    const card = geometry.getAttribute('gfCard')
    for (let i = 0; i < p.count; i++) grow(p.getX(i), p.getY(i), p.getZ(i), Math.max(Math.abs(card.getX(i)), Math.abs(card.getY(i))))
  }
  return { side, top, bottom }
}

const singles = new WeakMap<THREE.Material, THREE.Material>()
/** The version of a shared material that works on an ordinary mesh. */
function single(m: THREE.Material): THREE.Material {
  let s = singles.get(m)
  if (!s) singles.set(m, (s = placeMesh(m)))
  return s
}

const mixColor = (a: THREE.ColorRepresentation, b: THREE.ColorRepresentation, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t)
