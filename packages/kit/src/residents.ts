import { clamp, hypot, Rng } from '@gf/core'
import { type TownPlan, townCustoms } from '@gf/world'
import { uses } from './spots.ts'

export interface Point {
  x: number
  z: number
}

/** Something to do out of doors for part of a day. */
export interface Stay extends Point {
  /** Hours of the day. */
  from: number
  to: number
  /** An activity of @gf/ai: 'work', 'rest', 'socialize', 'play'. */
  doing: string
  /** Meters around the point. */
  radius: number
  /** Clips that show it, if it isn't done in the usual way. */
  acts?: readonly string[]
}

export interface Workplace extends Point {
  trade: string
  radius: number
  acts: readonly string[]
}

/** One of the many people who live in a town. */
export interface Resident {
  id: string
  age: number
  /** 0..1, different for everyone. */
  luck: number
  /** Where their front door is. */
  home: Point
  /** Where they work, if that's out of doors. */
  work: Workplace | null
}

/** Where the people of a town meet. */
export interface Haunts {
  square: Point & { radius: number }
  wells: Point[]
  shrines: Point[]
  seats: Point[]
}

const far = (a: Point, b: Point) => hypot(a.x - b.x, a.z - b.z)
const nearest = <T extends Point>(from: Point, all: readonly T[], within: number): T | null => {
  let best: T | null = null
  let top = within
  for (const p of all) {
    const d = far(from, p)
    if (d < top) {
      top = d
      best = p
    }
  }
  return best
}

export function hauntsOf(plan: TownPlan): Haunts {
  const { square, site } = plan
  const things = (test: (prop: string) => boolean) => plan.props.filter((p) => test(p.prop))
  return {
    square: square
      ? { x: square.x, z: square.z, radius: Math.min(square.width, square.depth) * 0.4 }
      : { x: site.x, z: site.z, radius: Math.min(9, plan.radius * 0.3) },
    wells: things((p) => p === 'well' || p === 'fountain'),
    shrines: things((p) => uses.get(p)?.for.includes('pray') ?? false),
    seats: things((p) => uses.get(p)?.act === 'sit'),
  }
}

/** Every place in a town where someone could work out of doors. */
function workplaces(plan: TownPlan): Workplace[] {
  const out: Workplace[] = []
  for (const { x, z, prop } of plan.props) {
    const use = uses.get(prop)
    if (use?.trade && prop !== 'well') out.push({ x, z, radius: 1.5, trade: use.trade, acts: [use.act] })
  }
  for (const [plots, hands] of [
    [plan.gardens, 1],
    [plan.fields, 2],
  ] as const)
    for (const { x, z, width, depth } of plots) {
      const radius = clamp(Math.min(width, depth) / 2 - 0.5, 1, 9)
      for (let i = 0; i < hands; i++) out.push({ x, z, radius, trade: 'farmer', acts: ['dig', 'gather'] })
    }
  return out
}

/**
 * Everyone who lives in the homes of a town. They follow from its plan, so
 * the same town always has the same people and nobody has to be saved. The
 * story's own houses are left to the story.
 */
export function residentsOf(plan: TownPlan): Resident[] {
  const { site } = plan
  const household = townCustoms.of(typeof site.style === 'string' ? site.style : site.style[0]).household ?? 5.2
  const rng = new Rng(`folk/${site.id}/${site.seed ?? 0}`)
  const free = workplaces(plan)
  const out: Resident[] = []
  for (const lot of plan.lots) {
    if (lot.role !== 'home' || lot.fixed) continue
    const many = clamp(Math.round(rng.gauss(household, household * 0.28)), 1, Math.ceil(household * 1.8))
    for (let i = 0; i < many; i++) {
      // Two grown-ups, then children, and in some homes a grandparent.
      const age = i < 2 ? rng.int(20, 56) : rng.chance(0.18) ? rng.int(60, 80) : rng.int(5, 19)
      const work = age >= 14 && age < 60 && rng.chance(0.7) ? nearest(lot.door, free, 75) : null
      if (work) free.splice(free.indexOf(work), 1)
      out.push({ id: `${lot.id}/${i}`, age, luck: rng.float(), home: { x: lot.door.x, z: lot.door.z }, work })
    }
  }
  return out
}

/** What someone does out of doors on one day, in order. At all other hours they're at home. */
export function dayOf(r: Resident, town: Haunts, day: number): Stay[] {
  const rng = new Rng(`day/${r.id}/${day}`)
  // Not everyone gets up at once, but everyone does so at about their own time.
  const shift = (r.luck - 0.5) * 1.6 + rng.range(-0.15, 0.15)
  const out: Stay[] = []
  const stay = (from: number, hours: number, doing: string, at: Point & { radius?: number }, radius = 5, acts?: readonly string[]) =>
    out.push({ from: from + shift, to: from + shift + hours, doing, x: at.x, z: at.z, radius: at.radius ?? radius, acts })
  const { square, wells, shrines, seats } = town
  /** Somewhere to sit close to home, or their own doorstep. */
  const bench = nearest(r.home, seats, 30) ?? r.home

  if (r.age < 14) {
    // Most play where the others are. Some stay in front of the house.
    const ground = r.luck < 0.7 ? { x: square.x, z: square.z } : r.home
    if (rng.chance(0.85)) stay(8.6, rng.range(1.8, 3), 'play', ground, 10)
    stay(13.4, rng.range(2.4, 4), 'play', ground, 10)
    return out
  }
  if (r.age >= 60) {
    const shrine = nearest(r.home, shrines, 90)
    if (shrine && rng.chance(0.35)) stay(8, 0.7, 'pray', shrine, 3)
    if (rng.chance(0.75)) stay(9.4, rng.range(1.2, 2.4), 'rest', bench, 4)
    stay(14, rng.range(1.5, 3), rng.chance(0.6) ? 'socialize' : 'rest', rng.chance(0.65) ? square : bench, 5)
    return out
  }
  if (r.work) {
    const { work } = r
    stay(7.2, 4.7, 'work', work, work.radius, work.acts)
    if (rng.chance(0.4)) stay(12, 0.8, 'eat', nearest(work, seats, 30) ?? square, 4)
    stay(13.1, 4.4, 'work', work, work.radius, work.acts)
  } else {
    // Most of their work is indoors. They come out to fetch something, to clean up, and for a word with the neighbors.
    const errand = (from: number) => {
      const well = nearest(r.home, wells, 120)
      const what = rng.pick(['sweep', 'talk', 'visit', ...(well ? ['well', 'well'] : [])])
      if (what === 'well' && well) stay(from, rng.range(0.4, 0.8), 'work', well, 3, ['crank', 'gather'])
      else if (what === 'sweep') stay(from, rng.range(0.5, 1), 'work', r.home, 2.5, ['sweep'])
      else stay(from, rng.range(0.7, 1.6), 'socialize', square)
    }
    if (rng.chance(0.8)) errand(rng.range(7.6, 10.6))
    if (rng.chance(0.8)) errand(rng.range(12.8, 15.6))
  }
  if (rng.chance(0.55)) {
    const out = rng.chance(0.7)
    stay(18, rng.range(1, 2.6), out ? 'socialize' : 'rest', out ? square : bench)
  }
  return out
}

/** What they're supposed to be doing at an hour, or null if that's at home. */
export const stayAt = (day: readonly Stay[], hour: number): Stay | null => day.find((s) => hour >= s.from && hour < s.to) ?? null
