import { Dressing } from './dress.ts'
import { Layout } from './layout.ts'
import './rampart.ts'
import { corners, rect, rectOf } from './shapes.ts'
import type { Spot, TownGround, TownPlan, TownSite } from './types.ts'

/**
 * Lay out a settlement: its streets, houses, yards, square, walls, and fields.
 * The same site on the same ground always gives the same town, whoever asks.
 *
 *   const plan = planTown({ id: 'elmford', x: 0, z: 0, radius: 110, style: 'cottage' }, land)
 *   plan.lots[0].door // where to knock
 *
 * `land` can be a loaded `Land`, or anything else that knows heights and water.
 */
export function planTown(site: TownSite, ground: TownGround): TownPlan {
  let town = new Layout(site, ground)
  town.run()
  // How many houses fit between crooked lanes only shows once they stand. When many
  // people are left without one, start over with more lanes, as long as that helps.
  for (let roomy = 1.6; roomy < 5 && town.housed < 0.9; roomy *= 1.6) {
    const wider = new Layout(site, ground, roomy)
    wider.run()
    if (wider.housed < town.housed + 0.02) break
    town = wider
  }
  const extra = new Dressing(town)
  extra.run()
  const streets = town.streets()
  const { square, lots, walls } = town
  const { props, gardens, fields } = extra
  const bounds: [number, number, number, number] = [site.x, site.z, site.x, site.z]
  const cover = (p: Spot, by: number) => {
    bounds[0] = Math.min(bounds[0], p.x - by)
    bounds[1] = Math.min(bounds[1], p.z - by)
    bounds[2] = Math.max(bounds[2], p.x + by)
    bounds[3] = Math.max(bounds[3], p.z + by)
  }
  // Far enough out for the ground to ease back to where it was.
  for (const s of streets) for (const p of s.points) cover(p, s.width / 2 + 8)
  for (const l of lots) for (const p of corners(rectOf(l.x, l.z, l.yaw, l.box))) cover(p, 9)
  for (const f of [...gardens, ...fields]) for (const p of corners(rect(f.x, f.z, f.yaw, f.width, f.depth))) cover(p, 3)
  for (const w of walls) for (const p of w.ring) cover(p, 12)
  for (const p of props) cover(p, 3)
  if (square) for (const p of corners(rect(square.x, square.z, square.yaw, square.width, square.depth))) cover(p, 9)
  return {
    site,
    bounds,
    radius: town.radius,
    housed: town.housed,
    square,
    streets,
    lots,
    props,
    gardens,
    fields,
    walls,
    green: extra.green(),
  }
}
