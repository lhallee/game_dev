import { hypot } from '@gf/core'
import { Vector3 } from 'three'
import type { Side } from '../bones.ts'
import type { Take } from './bvh.ts'

export const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'] as const

/** An arm and a leg, as indices of a recording's joints. -1 is a joint that isn't there. */
export interface SideMatch {
  shoulder: number
  upperArm: number
  lowerArm: number
  hand: number
  /** From the palm outward, for each finger in the order of `FINGERS`. */
  fingers: number[][]
  upperLeg: number
  lowerLeg: number
  foot: number
  toes: number
}
/** Which joints of a recording do the work of which of our bones. */
export interface Match extends Record<Side, SideMatch> {
  hips: number
  /** From above the hips to the joint that carries the arms. */
  spine: number[]
  neck: number[]
  head: number
}
export type MatchPart = Exclude<keyof SideMatch, 'fingers'> | 'hips' | 'head'

/** What programs call each part, the surest name first. */
const WORDS: Record<string, readonly string[]> = {
  upperLeg: ['upperleg', 'upleg', 'thigh', 'femur', 'hip'],
  lowerLeg: ['lowerleg', 'lowleg', 'loleg', 'calf', 'shin', 'knee', 'tibia', 'leg'],
  foot: ['foot', 'ankle'],
  toes: ['toes', 'toebase', 'toe', 'ball', 'forefoot'],
  upperArm: ['upperarm', 'uparm', 'shldr', 'humerus', 'bicep', 'arm', 'shoulder'],
  lowerArm: ['lowerarm', 'lowarm', 'loarm', 'forearm', 'elbow', 'radius', 'ulna'],
  shoulder: ['clavicle', 'collarbone', 'collar', 'scapula', 'shoulder'],
  hand: ['hand', 'wrist', 'palm'],
}
const SIDED: Record<string, Side> = {
  left: 'left',
  l: 'left',
  lft: 'left',
  lf: 'left',
  right: 'right',
  r: 'right',
  rgt: 'right',
  rt: 'right',
}
const KNOWN = new Set(Object.values(WORDS).flat())
const FINGER_WORDS: Record<string, number> = { thumb: 0, index: 1, middle: 2, mid: 2, ring: 3, pinky: 4, little: 4, pinkie: 4 }

interface Name {
  side: Side | null
  part: string
  number: number
}

/** Read a joint's name: which side it is on, what it is, and its number. */
function readNames(names: readonly string[]): Name[] {
  const words = names.map((n) =>
    // Only what follows a colon is the joint's own name.
    (n.replace(/^.*:/, '').match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? []).map((w) => w.toLowerCase()),
  )
  // Many programs start every name with the same word, such as "Bip01" or "mixamorig".
  for (let again = true; again; ) {
    const first = words.find((w) => w.length > 1)?.[0]
    const same = first === undefined || first in SIDED ? 0 : words.filter((w) => w[0] === first).length
    again = same > 2 && same >= words.length * 0.8
    if (again) for (const w of words) if (w[0] === first) w.shift()
  }
  return words.map((all) => {
    let side: Side | null = null
    let number = 0
    const rest: string[] = []
    for (let w of all) {
      if (/^\d/.test(w)) {
        number = Number(w)
        continue
      }
      if (!side) {
        // "leftarm", or "lfoot" if what remains is a word we know.
        const joined = /^(left|right)(.+)$/.exec(w) ?? (KNOWN.has(w.slice(1)) && !KNOWN.has(w) ? /^(l|r)(.+)$/.exec(w) : null)
        if (w in SIDED) {
          side = SIDED[w]
          continue
        }
        if (joined) {
          side = SIDED[joined[1]]
          w = joined[2]
        }
      }
      rest.push(w)
    }
    return { side, part: rest.join(''), number }
  })
}

const empty = (): SideMatch => ({
  shoulder: -1,
  upperArm: -1,
  lowerArm: -1,
  hand: -1,
  fingers: [[], [], [], [], []],
  upperLeg: -1,
  lowerLeg: -1,
  foot: -1,
  toes: -1,
})

/** The bones of a recording as a tree, with lengths. */
class Tree {
  readonly parent: number[]
  readonly children: number[][]
  /** Distance to the parent. */
  readonly length: number[]
  /** Length of the longest chain below each joint, tip included. */
  readonly reach: number[]
  /** Joints below each joint, itself included. */
  readonly size: number[]
  constructor(take: Take) {
    const { joints } = take
    this.parent = joints.map((j) => j.parent)
    this.children = joints.map((_, i) => joints.flatMap((j, k) => (j.parent === i ? [k] : [])))
    // Measured in a frame, because some files move joints instead of giving offsets.
    this.length = joints.map((_, i) => hypot(take.places[i * 3], take.places[i * 3 + 1], take.places[i * 3 + 2]))
    this.reach = joints.map((j) => j.tip?.length() ?? 0)
    this.size = joints.map(() => 1)
    for (let i = joints.length - 1; i > 0; i--) {
      const p = this.parent[i]
      if (p < 0) continue
      this.reach[p] = Math.max(this.reach[p], this.reach[i] + this.length[i])
      this.size[p] += this.size[i]
    }
  }
  /** From a joint up to the root, itself first. */
  above(i: number): number[] {
    const out: number[] = []
    for (let j = i; j >= 0; j = this.parent[j]) out.push(j)
    return out
  }
  /** The lowest joint that both hang from. */
  shared(a: number, b: number): number {
    const up = new Set(this.above(a))
    return this.above(b).find((j) => up.has(j)) ?? 0
  }
  /** The chain from just below `top` down to `end`. */
  path(top: number, end: number): number[] {
    const up = this.above(end)
    const at = up.indexOf(top)
    return up.slice(0, at < 0 ? up.length : at).reverse()
  }
  /** Down from a joint along the longest way. */
  longest(i: number): number[] {
    const out = [i]
    for (;;) {
      const next = this.children[out[out.length - 1]]
      if (!next.length) return out
      out.push(next.reduce((a, b) => (this.reach[b] + this.length[b] > this.reach[a] + this.length[a] ? b : a)))
    }
  }
}

/** Find our bones in a recording: by their names, or by the shape of the skeleton where names say nothing. */
export function matchBones(take: Take, given: Partial<Record<string, string>> = {}): Match {
  const tree = new Tree(take)
  const names = readNames(take.joints.map((j) => j.name))
  const out: Match = { hips: -1, spine: [], neck: [], head: -1, left: empty(), right: empty() }
  for (const side of ['left', 'right'] as const) byName(names, side, out[side])
  for (const [key, name] of Object.entries(given)) set(take, out, key, name)
  if (!complete(out)) byShape(take, tree, out)
  if (!complete(out)) {
    const missing = SIDES_PARTS.filter(([s, p]) => out[s][p] < 0).map(([s, p]) => s + p[0].toUpperCase() + p.slice(1))
    throw new Error(
      `Can't tell which joints of this recording are ${missing.join(', ')}. Say so with \`bones\`, for example { ${missing[0]}: '${take.joints[1]?.name ?? 'Joint'}' }. It has: ${take.joints.map((j) => j.name).join(', ')}.`,
    )
  }
  finish(take, tree, names, out)
  return out
}

const NEEDED = ['upperLeg', 'lowerLeg', 'foot', 'upperArm', 'lowerArm', 'hand'] as const
const SIDES_PARTS = (['left', 'right'] as const).flatMap((s) => NEEDED.map((p) => [s, p] as const))
const complete = (m: Match) => SIDES_PARTS.every(([s, p]) => m[s][p] >= 0)

/** Take the caller's word for a bone: `{ leftUpperLeg: 'Bone_12', head: 'Skull' }`. */
function set(take: Take, out: Match, key: string, name: string | undefined) {
  const i = take.joints.findIndex((j) => j.name === name)
  if (i < 0) throw new Error(`This recording has no joint "${name}". It has: ${take.joints.map((j) => j.name).join(', ')}.`)
  if (key === 'hips' || key === 'head') {
    out[key] = i
    return
  }
  const side = /^(left|right)(.+)$/.exec(key)
  const part = side ? ((side[2][0].toLowerCase() + side[2].slice(1)) as keyof SideMatch) : null
  if (!side || !part || part === 'fingers' || !(part in out.left))
    throw new Error(`"${key}" isn't a bone that recordings can fill. Use names like hips, head, leftUpperLeg, or rightHand.`)
  out[side[1] as Side][part] = i
}

function byName(names: readonly Name[], side: Side, out: SideMatch) {
  const used = new Set<number>()
  const find = (part: string) => {
    for (const word of WORDS[part]) {
      const i = names.findIndex((n, k) => n.side === side && n.part === word && !used.has(k))
      if (i < 0) continue
      used.add(i)
      return i
    }
    return -1
  }
  // "LeftShoulder" is a collarbone if there is a "LeftArm" too, and an upper arm otherwise. "LeftHip" is a thigh. Order settles it.
  for (const part of ['upperLeg', 'lowerLeg', 'foot', 'toes', 'upperArm', 'lowerArm', 'hand', 'shoulder'] as const) out[part] = find(part)
  names.forEach((n, i) => {
    if (n.side !== side || used.has(i)) return
    // "InHand" joints are bones of the palm.
    const finger = Object.keys(FINGER_WORDS).find((w) => n.part.includes(w) && !/toe|in/.test(n.part.replace(w, '')))
    if (finger) out.fingers[FINGER_WORDS[finger]].push(i)
  })
}

/** Work out what is what from how the joints hang together. */
function byShape(take: Take, tree: Tree, out: Match) {
  const n = take.joints.length
  // Legs and arms are the two largest pairs of twins.
  const pairs: { a: number; b: number; at: number; depth: number; reach: number }[] = []
  for (let i = 0; i < n; i++)
    for (const a of tree.children[i])
      for (const b of tree.children[i]) {
        if (b <= a) continue
        const ra = tree.reach[a] + tree.length[a]
        const rb = tree.reach[b] + tree.length[b]
        if (Math.abs(ra - rb) > 0.08 * Math.max(ra, rb) || Math.min(tree.longest(a).length, tree.longest(b).length) < 3) continue
        let depth = 0
        for (let j = i; j >= 0; j = tree.parent[j]) depth += tree.length[j] * (tree.parent[j] < 0 ? 0 : 1)
        pairs.push({ a, b, at: i, depth, reach: (ra + rb) / 2 })
      }
  pairs.sort((x, y) => y.reach - x.reach)
  const first = pairs[0]
  const second = pairs.find(
    (p) =>
      first && ![p.a, p.b].some((j) => [first.a, first.b].includes(j)) && !tree.above(p.at).some((j) => j === first.a || j === first.b),
  )
  if (!first || !second) return
  // Legs hang from nearer the root than arms do.
  const [legs, arms] =
    first.depth < second.depth || (first.depth === second.depth && first.reach > second.reach) ? [first, second] : [second, first]
  const right = sideways(take, tree, legs)
  const q = new Float64Array(n * 4)
  const p = new Float64Array(n * 3)
  take.solve(0, q, p)
  const way = (a: number, b: number) =>
    (p[a * 3] - p[b * 3]) * right.x + (p[a * 3 + 1] - p[b * 3 + 1]) * right.y + (p[a * 3 + 2] - p[b * 3 + 2]) * right.z
  const limb = (from: number) => {
    // The two long bones of a limb are the longest neighbors in its chain.
    const chain = tree.longest(from)
    let best = 0
    let most = -1
    for (let i = 0; i + 2 < chain.length; i++) {
      const long = Math.min(tree.length[chain[i + 1]], tree.length[chain[i + 2]])
      if (long > most) {
        most = long
        best = i
      }
    }
    return { before: best > 0 ? chain[best - 1] : -1, bones: chain.slice(best) }
  }
  for (const [pair, leg] of [
    [legs, true],
    [arms, false],
  ] as const) {
    const flip = way(pair.a, pair.b) > 0
    for (const [side, from] of [
      ['left', flip ? pair.b : pair.a],
      ['right', flip ? pair.a : pair.b],
    ] as const) {
      const { before, bones } = limb(from)
      const m = out[side]
      if (leg) [m.upperLeg, m.lowerLeg, m.foot, m.toes] = [bones[0], bones[1], bones[2], bones[3] ?? -1]
      else [m.shoulder, m.upperArm, m.lowerArm, m.hand] = [before, bones[0], bones[1], bones[2]]
    }
  }
}

/** Which way is right, for a skeleton without names: knees bend forward and feet point forward. */
function sideways(take: Take, tree: Tree, legs: { a: number; b: number; at: number }): Vector3 {
  const n = take.joints.length
  const q = new Float64Array(n * 4)
  const p = new Float64Array(n * 3)
  const at = (i: number) => new Vector3().fromArray(p, i * 3)
  const right = new Vector3()
  const chains = [legs.a, legs.b].map((i) => tree.longest(i))
  const steps = Math.min(take.count, 60)
  for (let s = 0; s < steps; s++) {
    take.solve(Math.floor((s * take.count) / steps), q, p)
    for (const c of chains) {
      const hip = at(c[0])
      const end = at(c[Math.min(c.length - 1, 2)])
      const down = end.clone().sub(hip)
      const size = down.length()
      down.normalize()
      const front = new Vector3()
      if (c.length > 3) front.copy(at(c[3])).sub(end).multiplyScalar(2)
      else front.copy(at(c[1])).sub(hip)
      front.addScaledVector(down, -front.dot(down))
      right.add(front.cross(down.negate()).divideScalar(size))
    }
  }
  return right.normalize()
}

/** Fill in the trunk and the small joints from the limbs. */
function finish(take: Take, tree: Tree, names: readonly Name[], out: Match) {
  const { left, right } = out
  if (out.hips < 0) out.hips = tree.shared(left.upperLeg, right.upperLeg)
  const chest = tree.shared(left.upperArm, right.upperArm)
  out.spine = tree.path(out.hips, chest)
  for (const m of [left, right]) {
    const between = tree.path(chest, m.upperArm).slice(0, -1)
    if (m.shoulder >= 0 && !between.includes(m.shoulder)) m.shoulder = -1
    if (m.shoulder < 0) m.shoulder = between[between.length - 1] ?? -1
    if (m.toes < 0) m.toes = tree.children[m.foot][0] ?? -1
    if (!m.fingers.some((f) => f.length)) {
      // Without names, fingers are the chains of a hand. The thumb starts nearest the wrist, and the others follow in a row.
      const [thumb, ...rest] = tree.children[m.hand].filter((c) => tree.size[c] > 1).sort((a, b) => tree.length[a] - tree.length[b])
      const place = (c: number) => take.joints[c].offset
      const ends = rest
        .flatMap((a) => rest.map((b) => [a, b]))
        .sort(([a, b], [c, d]) => place(c).distanceTo(place(d)) - place(a).distanceTo(place(b)))[0]
      if (ends) {
        const [index, little] =
          place(ends[0]).distanceTo(place(thumb)) < place(ends[1]).distanceTo(place(thumb)) ? ends : [ends[1], ends[0]]
        const across = place(little).clone().sub(place(index))
        rest.sort((a, b) => place(a).dot(across) - place(b).dot(across))
      }
      ;[thumb, ...rest].slice(0, 5).forEach((c, i) => {
        if (c !== undefined) m.fingers[i] = tree.longest(c)
      })
    }
    for (const f of m.fingers) f.sort((a, b) => a - b)
  }
  if (out.head < 0) {
    const arms = new Set([...tree.above(left.upperArm), ...tree.above(right.upperArm)])
    const named = names.findIndex((n) => n.side === null && (n.part === 'head' || n.part === 'skull'))
    if (named >= 0) out.head = named
    else {
      const up = tree.children[chest]
        .filter((c) => !arms.has(c))
        .sort((a, b) => tree.reach[b] + tree.length[b] - tree.reach[a] - tree.length[a])[0]
      if (up !== undefined) {
        const chain = tree.longest(up)
        // The last joint may be the crown of the head, which has nothing to turn.
        out.head = chain[Math.min(chain.length - 1, 1)]
      }
    }
  }
  if (out.head >= 0) out.neck = tree.path(chest, out.head).slice(0, -1)
}
