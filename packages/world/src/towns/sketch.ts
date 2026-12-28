import { hashString, Rng } from '@gf/core'
import { type BuildContext, type BuildingOptions, buildings } from '@gf/procgen/buildings/index'
import { shell } from '@gf/procgen/buildings/shell'
import { type Anchor, Builder, type Collider, type MakeOptions } from '@gf/procgen/geo/index'
import { type PropOptions, props } from '@gf/procgen/props/index'
import type { HouseModel, TownPlan, TownProp } from './types.ts'

/** What a building is like without what it looks like: enough to plan with and to bump into. */
export interface Sketch {
  /** Least x and z, then greatest. Eaves, porches, and steps included. */
  box: [number, number, number, number]
  height: number
  colliders: Collider[]
  anchors: Anchor[]
}

export const buildingOptions = (m: HouseModel): BuildingOptions => ({
  style: m.style,
  seed: m.seed,
  width: m.size?.[0],
  depth: m.size?.[1],
  doors: m.doors,
  wear: m.wear,
})

export const modelKey = (m: HouseModel) => `${m.style}/${m.seed}/${m.size?.join('x') ?? ''}/${m.doors}/${m.wear}`

const known = new Map<string, Sketch>()

/**
 * The generator's coarsest version without its shading. It makes the same
 * choices as the full model and has the same collision, for about a twentieth
 * of the time.
 */
export function sketch(m: HouseModel): Sketch {
  const key = modelKey(m)
  let s = known.get(key)
  if (!s) known.set(key, (s = draw(m)))
  return s
}

function draw(m: HouseModel): Sketch {
  const model = build(m, 2)
  const box = model.geometry.boundingBox
  model.geometry.dispose()
  if (!box || box.isEmpty())
    throw new Error(`The building style "${m.style}" drew nothing, so a town can't leave room for it. Check its build function.`)
  return {
    box: [box.min.x, box.min.z, box.max.x, box.max.z],
    height: box.max.y,
    colliders: model.colliders,
    anchors: model.anchors,
  }
}

/** How a building comes apart, without what it looks like. The same pieces as the full model has, for a fraction of the time. */
export function breakPlan(m: HouseModel) {
  const { plan, geometry } = build(m, 0)
  geometry.dispose()
  return plan
}

/** `buildings.make` without shading or simpler versions. A test compares the two. */
function build(m: HouseModel, level: 0 | 2) {
  const style = buildings.describe(m.style)
  const seed = `${m.style}:${m.seed}`
  const context: BuildContext = {
    rng: new Rng(`${seed}:plan`),
    pick: (key, choice, fallback) =>
      choice === undefined ? fallback : typeof choice === 'string' ? choice : choice[hashString(`${seed}:${key}`) % choice.length],
    options: buildingOptions(m),
    wear: m.wear,
    lamps: 0.6,
    doors: m.doors,
    // Furniture isn't solid, but it does break.
    furnished: level === 0,
  }
  const make: MakeOptions = { seed, small: [0.09, 0.42], finish: { surface: 'wood', bevel: 0.012, wear: 0.35 + m.wear * 0.6 } }
  const b = new Builder({ ...make, level })
  if ('build' in style) style.build(b, context)
  else shell(b, context, style)
  return level === 0 ? b.build({ ao: 0 }) : b.build({ ao: 0 }, null)
}

/** Meters in one section of things that repeat. Runs stretch them a little to come out even. */
const sections: Record<string, number> = {
  'rail-fence': 2.6,
  'picket-fence': 2.2,
  'wattle-fence': 2,
  'stone-wall': 2.4,
  palisade: 2,
  barricade: 2.2,
  rampart: 4,
}
export const sectionOf = (prop: string) => sections[prop] ?? 2.4

/** The parts of a prop that decide what it looks like. Props that agree on these share one model. */
export type PropModel = Pick<TownProp, 'prop' | 'variant' | 'seed' | 'length' | 'span'>
const lengthOf = (p: PropModel) => (p.length ? sectionOf(p.prop) : p.span)
export const propKey = (p: PropModel) => `${p.prop}/${p.variant ?? ''}/${p.seed}/${lengthOf(p) ?? ''}`
export const propOptions = (p: PropModel): PropOptions => ({ seed: p.seed, variant: p.variant, length: lengthOf(p) })

/** The same for props. */
export function sketchProp(p: PropModel): Sketch {
  const key = `prop:${propKey(p)}`
  let s = known.get(key)
  if (s) return s
  const def = props.describe(p.prop)
  const o = propOptions(p)
  // Props are made of small parts, so none may be left out.
  const b = new Builder({ seed: `${p.prop}:${p.seed}`, level: 2, small: [0, 0], finish: { wear: 0.58, loose: 0.002, bevel: 0.007 } })
  b.group({ turn: Math.PI, scale: 1 }, () => def.build(b, { wear: 0.35, variant: o.variant ?? def.variants?.[0] ?? '', length: o.length }))
  const model = b.build({ ao: 0, collide: def.collide ?? 'box' })
  const box = model.geometry.boundingBox
  model.geometry.dispose()
  s = {
    box: box && !box.isEmpty() ? [box.min.x, box.min.z, box.max.x, box.max.z] : [-0.2, -0.2, 0.2, 0.2],
    height: box?.max.y ?? 0,
    colliders: model.colliders,
    anchors: model.anchors,
  }
  known.set(key, s)
  return s
}

/** Every sketch a plan needs, for handing to another thread. */
export function forms(plan: TownPlan): [string, Sketch][] {
  const out = new Map<string, Sketch>()
  for (const l of plan.lots) out.set(modelKey(l.model), sketch(l.model))
  for (const p of plan.props) out.set(`prop:${propKey(p)}`, sketchProp(p))
  return [...out]
}
export const remember = (key: string, form: Sketch) => {
  if (!known.has(key)) known.set(key, form)
}
