import { clamp, lerp, type Rng, smoothstep } from '@gf/core'
import { Vector3 } from 'three'

/** A rounded mass of leaves at the end of a branch. */
export interface Puff {
  center: Vector3
  radius: number
  /** Vertical squash: 1 is a ball, 0.4 a flat pad. */
  flat: number
  /** Direction the branch arrives from. */
  along: Vector3
  hue: number
}

export interface Limb {
  points: Vector3[]
  radii: number[]
  /** 0 trunk, 1 limbs, 2 and up finer. */
  level: number
  /** Distance from the ground along the wood where it starts. */
  from: number
  phase: number
  /** Broken off, so its end shows bare wood. */
  broken?: boolean
}

export interface Skeleton {
  limbs: Limb[]
  puffs: Puff[]
  height: number
  /** Trunk radius at chest height. */
  girth: number
  /** Middle and half-extents of the crown. */
  center: Vector3
  spread: Vector3
}

/** The outline of a crown: height within it (0 bottom, 1 top) against width (0..1). */
export type CrownProfile = readonly (readonly [number, number])[]

export const crownProfiles = {
  ball: [
    [0, 0.45],
    [0.12, 0.78],
    [0.35, 1],
    [0.6, 0.98],
    [0.82, 0.74],
    [1, 0.22],
  ],
  egg: [
    [0, 0.5],
    [0.14, 0.86],
    [0.32, 1],
    [0.55, 0.88],
    [0.8, 0.54],
    [1, 0.12],
  ],
  tall: [
    [0, 0.55],
    [0.15, 0.9],
    [0.45, 1],
    [0.75, 0.75],
    [0.92, 0.4],
    [1, 0.12],
  ],
  vase: [
    [0, 0.3],
    [0.25, 0.55],
    [0.5, 0.82],
    [0.75, 1],
    [0.92, 0.82],
    [1, 0.4],
  ],
  dome: [
    [0, 0.95],
    [0.2, 1],
    [0.5, 0.92],
    [0.78, 0.66],
    [1, 0.2],
  ],
  umbrella: [
    [0, 0.62],
    [0.35, 0.95],
    [0.65, 1],
    [1, 0.72],
  ],
  column: [
    [0, 0.55],
    [0.12, 0.95],
    [0.5, 1],
    [0.85, 0.8],
    [1, 0.25],
  ],
  fountain: [
    [0, 0.95],
    [0.25, 1],
    [0.55, 0.9],
    [0.8, 0.68],
    [1, 0.25],
  ],
} satisfies Record<string, CrownProfile>
export type CrownShape = keyof typeof crownProfiles

export const profileAt = (p: CrownProfile, t: number): number => {
  for (let i = 1; i < p.length; i++) {
    const [t0, r0] = p[i - 1]
    const [t1, r1] = p[i]
    if (t <= t1) return lerp(r0, r1, smoothstep(t0, t1, t) * 0.5 + clamp((t - t0) / (t1 - t0), 0, 1) * 0.5)
  }
  return p[p.length - 1][1]
}

export interface TreeForm {
  trunk: {
    /** Trunks from one root. */
    stems?: number
    /** Meters the trunk wanders sideways, as a share of height. */
    wander?: number
    /** Tilt from vertical, in radians. */
    lean?: number
    /** How far the main trunk carries on through the crown, 0..1. */
    leader?: number
    /** Widening at the ground. 1 doubles the radius. */
    flare?: number
    /** Ridges running down into the roots. */
    buttress?: number
    roots?: number
    /** Woody knobs that rise from the roots around it, as swamp cypress has. */
    knees?: number
  }
  crown: {
    shape: CrownShape | CrownProfile
    /** Where leaves begin, as a share of height. */
    base: number
    /** Crown width as a share of height. */
    width: number
    /** Leaf masses, and their radius as a share of height. */
    puffs: number
    puff: number
    /** Vertical squash of each mass. */
    flat?: number
    /** Unevenness of the outline, 0..1. */
    lumps?: number
    /** Share of masses near the outside rather than filling the middle. */
    hollow?: number
  }
  branch: {
    /** Positive reaches up, negative hangs. */
    rise?: number
    /** Crookedness. */
    twist?: number
    /** High values run each branch back to the trunk; low values fork often. */
    direct?: number
    /** Radius of the outermost branches in meters. */
    tip?: number
  }
}

interface Node {
  p: Vector3
  dir: Vector3
  parent: number
  path: number
  /** Leaf masses this point carries. */
  load: number
  kids: number[]
  trunk: boolean
}

/**
 * Grow a tree. Leaf masses are laid out first, filling the crown's outline.
 * Then branches reach for them one at a time, each leaving from whichever
 * existing wood gives the shortest, straightest supply line. Last, wood
 * thickens with what it carries. Forks, limbs, and taper come out of that on
 * their own, the way they do in real trees.
 */
export function growSkeleton(
  form: TreeForm,
  height: number,
  girth: number,
  rng: Rng,
  o: { spare?: number; broken?: number } = {},
): Skeleton {
  const { trunk, crown, branch } = form
  const { rise = 0.3, twist = 0.5, direct = 0.35, tip = 0.022 } = branch
  const { leader = 0.5, wander = 0.03, lean = 0, stems = 1 } = trunk
  const profile = typeof crown.shape === 'string' ? crownProfiles[crown.shape] : crown.shape
  const base = height * crown.base
  const top = height
  const width = (height * crown.width) / 2

  // --- where the leaves go ---
  const shapeRng = rng.fork('crown')
  const puffR = height * crown.puff
  const puffs: Puff[] = []
  const lump = crown.lumps ?? 0.3
  const waves = Array.from({ length: 5 }, (_, i) => ({
    a: i + 1,
    p: shapeRng.range(0, 6.28),
    q: shapeRng.range(0, 6.28),
    h: shapeRng.range(1, 4),
    s: 1 / (1 + i * 0.5),
  }))
  const outline = (t: number, a: number) => {
    let w = 0
    for (const v of waves) w += Math.sin(v.a * a + v.p + t * v.h) * Math.cos(t * v.h * 1.7 + v.q) * v.s
    return profileAt(profile, t) * (1 + w * lump * 0.32)
  }
  const usable = Math.max(0.1, top - base - puffR * 1.3)
  const drift = new Vector3(shapeRng.range(-1, 1), 0, shapeRng.range(-1, 1)).multiplyScalar(width * 0.12)
  const flat = crown.flat ?? 0.82
  for (let i = 0; i < crown.puffs; i++) {
    let best: Vector3 | null = null
    let score = -1
    // Of a handful of random spots, take the one with the most room.
    for (let k = 0; k < 26; k++) {
      const t = shapeRng.float()
      const a = shapeRng.range(0, Math.PI * 2)
      const edge = Math.max(0, outline(t, a) * width - puffR * 0.72)
      const inner = crown.hollow ?? 0.72
      const r = edge * Math.sqrt(lerp(inner * inner, 1, shapeRng.float())) * (shapeRng.chance(0.16) ? shapeRng.float() : 1)
      const p = new Vector3(Math.cos(a) * r + drift.x * t, base + puffR * 0.55 + t * usable, Math.sin(a) * r + drift.z * t)
      let room = 9
      for (const q of puffs) room = Math.min(room, p.distanceTo(q.center) / (puffR + q.radius))
      // Prefer the outside; the middle is hidden anyway.
      const s = Math.min(room, 1.4) * (0.75 + 0.25 * (r / Math.max(0.1, edge)))
      if (s > score) {
        score = s
        best = p
      }
    }
    if (!best) continue
    // A few big masses and many small ones read better than equal lumps.
    const size = puffR * lerp(0.66, 1.42, shapeRng.float() ** 1.7) * (best.y > base + usable * 0.86 ? 0.85 : 1)
    puffs.push({ center: best, radius: size, flat: flat * shapeRng.range(0.9, 1.1), along: new Vector3(0, 1, 0), hue: shapeRng.float() })
  }

  // --- trunk ---
  const wood = rng.fork('wood')
  const nodes: Node[] = []
  const addNode = (p: Vector3, parent: number, isTrunk: boolean) => {
    const from = parent >= 0 ? nodes[parent] : null
    const dir = from ? new Vector3().subVectors(p, from.p).normalize() : new Vector3(0, 1, 0)
    nodes.push({ p, dir, parent, path: from ? from.path + from.p.distanceTo(p) : 0, load: 0, kids: [], trunk: isTrunk })
    if (from) from.kids.push(nodes.length - 1)
    return nodes.length - 1
  }
  const trunkTop = lerp(Math.max(base * 0.92, height * 0.16), top - puffR * 0.6, leader)
  for (let s = 0; s < stems; s++) {
    const a = (s / stems) * Math.PI * 2 + wood.range(0, 1)
    const splay = stems > 1 ? wood.range(0.12, 0.28) : 0
    const tilt = lean * wood.range(0.6, 1.2)
    const la = wood.range(0, Math.PI * 2)
    const steps = Math.max(6, Math.round(trunkTop / 0.55))
    const w1 = wood.range(0, 6.28)
    const w2 = wood.range(0, 6.28)
    let at = -1
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const y = t * trunkTop
      const bend = wander * height * t * (1 - 0.35 * t)
      const p = new Vector3(
        Math.cos(w1 + t * 4.2) * bend - Math.cos(w1) * bend * 0.6 + Math.cos(la) * tilt * y * (1 - t * 0.35) + drift.x * t * 0.5,
        y,
        Math.sin(w2 + t * 3.6) * bend - Math.sin(w2) * bend * 0.6 + Math.sin(la) * tilt * y * (1 - t * 0.35) + drift.z * t * 0.5,
      )
      if (stems > 1) p.add(new Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(girth * 1.1 + splay * y * (0.7 + 0.3 * t)))
      at = addNode(p, at, true)
    }
  }

  // --- branches reach for the leaves ---
  const open = puffs.map((_, i) => i)
  const v = new Vector3()
  const lowest = Math.max(0.9, base * 0.5)
  while (open.length > 0) {
    let bestCost = Infinity
    let bestNode = 0
    let bestAt = 0
    for (let k = 0; k < open.length; k++) {
      const target = puffs[open[k]].center
      for (let n = 0; n < nodes.length; n++) {
        const node = nodes[n]
        if (node.p.y < lowest) continue
        if (node.kids.length > 3) continue
        v.subVectors(target, node.p)
        const d = v.length()
        if (d < 1e-3) continue
        const turn = 1 - v.dot(node.dir) / d
        // Branches that would have to climb steeply down or leave the top of a long limb backward look wrong.
        const fall = Math.max(0, node.p.y - target.y - d * 0.35 * (1 - rise)) * (0.6 + rise)
        const crowd = node.kids.length > 1 ? 0.35 : 0
        const cost = d * (1 + turn * 0.55 + crowd) + fall + node.path * direct
        if (cost < bestCost) {
          bestCost = cost
          bestNode = n
          bestAt = k
        }
      }
    }
    const puff = puffs[open[bestAt]]
    open.splice(bestAt, 1)
    const from = nodes[bestNode]
    const to = puff.center
    const d = from.p.distanceTo(to)
    const dir = v.subVectors(to, from.p).normalize().clone()
    // Leave along the parent, then swing toward the light.
    const out = new Vector3(dir.x, 0, dir.z)
    const start = from.dir
      .clone()
      .multiplyScalar(from.trunk ? 0.42 : 0.6)
      .addScaledVector(dir, 0.75)
      .addScaledVector(out, 0.25)
      .add(new Vector3(0, rise * 0.25, 0))
      .normalize()
    const end = dir
      .clone()
      .add(new Vector3(0, rise * 0.9, 0))
      .normalize()
    const c1 = from.p.clone().addScaledVector(start, d * 0.38)
    const c2 = to.clone().addScaledVector(end, -d * 0.34)
    const steps = Math.max(2, Math.round(d / Math.max(0.35, height * 0.032)))
    const side = new Vector3(-dir.z, 0, dir.x).normalize()
    const over = new Vector3().crossVectors(dir, side)
    const p1 = wood.range(0, 6.28)
    const p2 = wood.range(0, 6.28)
    let at = bestNode
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const u = 1 - t
      const p = new Vector3()
        .addScaledVector(from.p, u * u * u)
        .addScaledVector(c1, 3 * u * u * t)
        .addScaledVector(c2, 3 * u * t * t)
        .addScaledVector(to, t * t * t)
      const k = Math.sin(t * Math.PI) * d * twist * 0.09
      p.addScaledVector(side, Math.sin(p1 + t * 7) * k + wood.range(-0.3, 0.3) * k).addScaledVector(over, Math.sin(p2 + t * 5.3) * k)
      at = addNode(p, at, false)
    }
    puff.along.copy(nodes[at].dir)
    for (let n = at; n >= 0; n = nodes[n].parent) nodes[n].load++
  }

  // --- thickness ---
  // Wood carries sap in proportion to its cross-section, so area adds up at forks. The exponent makes the trunk come out as asked.
  const total = Math.max(2, puffs.length / stems)
  const power = clamp(Math.log(total) / Math.log(Math.max(1.5, girth / tip)), 0.3, 1.2)
  const radius = (load: number) => tip * Math.max(1, load) ** (1 / power)

  // --- split into limbs that each follow their heaviest child ---
  const limbs: Limb[] = []
  const follow = (startNode: number, parent: number, level: number) => {
    const points: Vector3[] = []
    const radii: number[] = []
    const limb: Limb = { points, radii, level, from: parent >= 0 ? nodes[parent].path : 0, phase: wood.float() }
    if (parent >= 0) {
      points.push(nodes[parent].p.clone())
      radii.push(Math.min(radius(nodes[parent].load) * 0.92, radius(nodes[startNode].load) * 1.45))
    }
    let n = startNode
    const queue: [number, number][] = []
    for (;;) {
      const node = nodes[n]
      points.push(node.p.clone())
      radii.push(radius(node.load))
      if (node.kids.length === 0) break
      let main = node.kids[0]
      for (const k of node.kids) if (nodes[k].load > nodes[main].load || (nodes[k].load === nodes[main].load && nodes[k].trunk)) main = k
      for (const k of node.kids) if (k !== main) queue.push([k, n])
      // An unused leader stops where its last branch leaves.
      if (nodes[main].load === 0) {
        for (let q = main, left = 3; q !== undefined && left > 0; q = nodes[q].kids[0], left--) {
          points.push(nodes[q].p.clone())
          radii.push(tip * left * 0.4)
        }
        break
      }
      n = main
    }
    // Even out the steps at forks into a smooth taper.
    for (let pass = 0; pass < 3; pass++)
      for (let i = 1; i < radii.length - 1; i++) radii[i] = (radii[i - 1] + radii[i] * 2 + radii[i + 1]) / 4
    radii[radii.length - 1] = Math.min(radii[radii.length - 1], tip * 0.7)
    limbs.push(limb)
    for (const [k, at] of queue) if (nodes[k].load > 0) follow(k, at, level + 1)
  }
  nodes.forEach((n, i) => {
    if (n.parent < 0) follow(i, -1, 0)
  })

  // Dead trees lose ends.
  if (o.broken) {
    const snap = rng.fork('snap')
    for (const l of limbs) {
      if (l.level === 0 || !snap.chance(o.broken)) continue
      const keep = Math.max(3, Math.round(l.points.length * snap.range(0.3, 0.8)))
      if (keep >= l.points.length) continue
      l.points.length = l.radii.length = keep
      l.broken = true
    }
  }

  const lo = new Vector3(Infinity, Infinity, Infinity)
  const hi = new Vector3(-Infinity, -Infinity, -Infinity)
  for (const p of puffs) {
    lo.min(v.copy(p.center).subScalar(p.radius))
    hi.max(v.copy(p.center).addScalar(p.radius))
  }
  if (puffs.length === 0) {
    lo.set(-1, 0, -1)
    hi.set(1, height, 1)
  }
  return { limbs, puffs, height, girth, center: lo.clone().add(hi).multiplyScalar(0.5), spread: hi.sub(lo).multiplyScalar(0.5) }
}
