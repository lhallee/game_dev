import { hash01, hypot } from '@gf/core'
import type { Mechanics, Rope } from '@gf/physics'
import { noiseAt, type RenderService, SurfaceMaterial } from '@gf/render'
import {
  attribute,
  cos,
  cross,
  dot,
  Fn,
  float,
  fract,
  mix,
  type N,
  normalLocal,
  positionPrevious,
  sin,
  smoothstep,
  storage,
  varying,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import { Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { Ranges } from './ranges.ts'

/** Points of all ropes, two vec4s each: where it is and how far along the rope, then where it was one frame ago. */
const VEC4S = 2
const FLOATS = VEC4S * 4
const SIDES = 7
const RINGS = 3
/** Length of a chain link over the thickness of its iron. */
const LINK = 5.2

interface Line {
  rope: Rope
  from: number
  count: number
  /** It has been drawn where it lies, so nothing needs to be sent. */
  still: boolean
  fresh: boolean
}

/**
 * Draws every rope and chain in the world in two draw calls. The points come
 * from the simulation, and the vertex shader bends a tube or sets a link
 * between them.
 */
export class Lines {
  private readonly lines = new Map<Rope, Line>()
  private readonly room: Ranges
  private readonly attr: THREE.StorageBufferAttribute
  private readonly data: Float32Array
  private readonly ropes: THREE.Mesh<THREE.InstancedBufferGeometry>
  private readonly chains: THREE.Mesh<THREE.InstancedBufferGeometry>
  private readonly anchor = new Vector3()
  private changed = false

  constructor(render: RenderService, mechanics: Mechanics, capacity = 6000) {
    this.room = new Ranges(capacity)
    this.data = new Float32Array(capacity * FLOATS)
    this.attr = new THREE.StorageBufferAttribute(this.data, 4)
    this.attr.setUsage(THREE.DynamicDrawUsage)
    const points = storage(this.attr as any, 'vec4', capacity * VEC4S).toReadOnly()
    this.ropes = mesh('ropes', tube(), ropeMaterial(points))
    this.chains = mesh('chains', link(), chainMaterial(points))
    render.add(this.ropes)
    render.add(this.chains)
    for (const r of mechanics.ropes) this.add(r)
  }

  add(rope: Rope) {
    const { count } = rope
    const from = this.room.take(count)
    if (from < 0) {
      console.warn(`Too many ropes to draw: ${this.room.size} points is the most. The rest are simulated but not shown.`)
      return
    }
    if (this.lines.size === 0) this.move(new Vector3().fromArray(rope.points))
    this.lines.set(rope, { rope, from, count, still: false, fresh: true })
    this.changed = true
  }
  remove(rope: Rope) {
    const l = this.lines.get(rope)
    if (!l) return
    this.room.give(l.from, l.count)
    this.lines.delete(rope)
    this.changed = true
  }

  /** Points are relative to this, so that numbers stay small. */
  private move(to: Vector3) {
    this.anchor.copy(to)
    for (const m of [this.ropes, this.chains]) m.position.copy(to)
    for (const l of this.lines.values()) {
      l.still = false
      l.fresh = true
    }
  }

  update(alpha: number) {
    if (!this.lines.size && !this.changed) return
    for (const [rope, l] of this.lines) {
      // Cutting a rope leaves it with fewer points.
      if (rope.count === l.count) continue
      this.remove(rope)
      this.add(rope)
    }
    if (this.changed) this.arrange()
    let first = true
    for (const l of this.lines.values()) {
      if (first && hypot(l.rope.points[0] - this.anchor.x, l.rope.points[2] - this.anchor.z) > 1500)
        this.move(new Vector3().fromArray(l.rope.points))
      first = false
      this.write(l, alpha)
    }
  }

  private write(l: Line, alpha: number) {
    const { rope, from, count } = l
    if (rope.resting && l.still) return
    const { data, anchor } = this
    const step = rope.length / (count - 1)
    const { points: p, last } = rope
    for (let i = 0; i < count; i++) {
      const o = (from + i) * FLOATS
      const k = i * 3
      const x = last[k] + (p[k] - last[k]) * alpha - anchor.x
      const y = last[k + 1] + (p[k + 1] - last[k + 1]) * alpha - anchor.y
      const z = last[k + 2] + (p[k + 2] - last[k + 2]) * alpha - anchor.z
      data[o + 4] = l.fresh ? x : data[o]
      data[o + 5] = l.fresh ? y : data[o + 1]
      data[o + 6] = l.fresh ? z : data[o + 2]
      data[o] = x
      data[o + 1] = y
      data[o + 2] = z
      data[o + 3] = i * step
    }
    l.fresh = false
    // One more round after it stops, so that its path ends too.
    l.still = rope.resting
    if (this.attr.updateRanges.length > 64) {
      this.attr.clearUpdateRanges()
      this.attr.addUpdateRange(0, this.room.end * FLOATS)
    } else this.attr.addUpdateRange(from * FLOATS, count * FLOATS)
    this.attr.needsUpdate = true
  }

  /** List the pieces to draw. Only needed when ropes come and go. */
  private arrange() {
    this.changed = false
    const tubes: number[] = []
    const links: number[] = []
    const side = new Vector3()
    for (const { rope: r, from, count } of this.lines.values()) {
      const n = count - 1
      const step = r.length / n
      // Sagging ropes stay in an upright plane, so its normal never lines up with them.
      side.set(r.points[2] - r.points[n * 3 + 2], 0, r.points[n * 3] - r.points[0])
      if (side.lengthSq() < 1e-4) side.set(1, 0, 0.3)
      side.normalize()
      const seed = hash01(from, count, 9)
      if (r.kind === 'rope')
        for (let i = 0; i < n; i++) tubes.push(from + i, r.radius, i > 0 ? 1 : 0, i < n - 1 ? 1 : 0, side.x, side.z, seed, step)
      else {
        const pitch = r.radius * (LINK - 1.7)
        const many = Math.max(1, Math.round(r.length / pitch))
        for (let i = 0; i < many; i++)
          links.push(from, r.radius, (((i + 0.5) / many) * r.length) / step, n, side.x, side.z, i % 2, (0.5 * r.length) / many / step)
      }
    }
    fill(this.ropes, tubes)
    fill(this.chains, links)
  }

  dispose() {
    for (const m of [this.ropes, this.chains]) {
      m.removeFromParent()
      m.geometry.dispose()
    }
  }
}

/** Put the lists into per-instance attributes. */
function fill(m: THREE.Mesh<THREE.InstancedBufferGeometry>, list: number[]) {
  const n = list.length / 8
  const g = m.geometry
  m.visible = n > 0
  if (!n) return
  const old = g.getAttribute('one') as THREE.InstancedBufferAttribute
  if (old.count < n) {
    const room = Math.ceil(n * 1.6)
    g.setAttribute('one', new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4))
    g.setAttribute('two', new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4))
  }
  const [one, two] = [g.getAttribute('one'), g.getAttribute('two')] as THREE.InstancedBufferAttribute[]
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 4; k++) {
      one.array[i * 4 + k] = list[i * 8 + k]
      two.array[i * 4 + k] = list[i * 8 + 4 + k]
    }
  one.needsUpdate = two.needsUpdate = true
  g.instanceCount = n
}

function mesh(name: string, g: THREE.InstancedBufferGeometry, material: THREE.Material) {
  const m = new THREE.Mesh(g, material)
  m.name = name
  m.frustumCulled = false
  m.castShadow = m.receiveShadow = true
  m.visible = false
  return m
}

function instanced(position: number[], normal: number[], index: number[]): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  g.setAttribute('one', new THREE.InstancedBufferAttribute(new Float32Array(4), 4))
  g.setAttribute('two', new THREE.InstancedBufferAttribute(new Float32Array(4), 4))
  g.setIndex(index)
  g.instanceCount = 0
  return g
}

/** One stretch of rope. X and Y go around it, and Z from 0 to 1 along it. */
function tube() {
  const position: number[] = []
  const index: number[] = []
  for (let j = 0; j <= RINGS; j++)
    for (let i = 0; i <= SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2
      position.push(Math.cos(a), Math.sin(a), j / RINGS)
    }
  for (let j = 0; j < RINGS; j++)
    for (let i = 0; i < SIDES; i++) {
      const a = j * (SIDES + 1) + i
      const b = a + SIDES + 1
      index.push(a, a + 1, b, b, a + 1, b + 1)
    }
  return instanced(
    position,
    position.map((v, i) => (i % 3 === 2 ? 0 : v)),
    index,
  )
}

/** One link of a chain, long along Z. Its iron is 2 thick, so that it scales by the chain's radius. */
function link() {
  const [around, thick] = [18, 7]
  const [wide, long] = [1.45, LINK / 2 - 1]
  const position: number[] = []
  const normal: number[] = []
  const index: number[] = []
  for (let i = 0; i <= around; i++) {
    const a = (i / around) * Math.PI * 2
    const [c, s] = [Math.cos(a), Math.sin(a)]
    // Two straight sides joined by half circles.
    const z = s * wide + Math.sign(s) * (long - wide)
    for (let j = 0; j <= thick; j++) {
      const b = (j / thick) * Math.PI * 2
      const [u, w] = [Math.cos(b), Math.sin(b)]
      position.push(c * wide + c * u, w, z + s * u)
      normal.push(c * u, w, s * u)
    }
  }
  for (let i = 0; i < around; i++)
    for (let j = 0; j < thick; j++) {
      const a = i * (thick + 1) + j
      const b = a + thick + 1
      index.push(a, a + 1, b, b, a + 1, b + 1)
    }
  return instanced(position, normal, index)
}

const one = () => attribute('one', 'vec4')
const two = () => attribute('two', 'vec4')

/** A direction square to `t`, near `side` if possible. */
const beside = (t: N, side: N): N => {
  const a = side.sub(t.mul(dot(side, t)))
  const b = vec3(0, 1, 0).sub(t.mul(t.y))
  return mix(b, a, smoothstep(0.02, 0.1, dot(a, a))).normalize()
}

function ropeMaterial(points: N): THREE.NodeMaterial {
  const m = new SurfaceMaterial({ roughness: 0.95, traits: { rim: 0.25, wrap: 0.25 } })
  m.name = 'rope'
  const at = (i: N, past: number): N => points.element(i.mul(VEC4S).add(past)).xyz
  /** The curve through four points, and its direction. */
  const curve = (past: number, k: N): { p: N; t: N } => {
    const i = one().x.toUint()
    const b = at(i, past).toVar()
    const c = at(i.add(1), past).toVar()
    // Past an end, the rope goes on the way it was going.
    const a = one()
      .z.greaterThan(0.5)
      .select(at(i.sub(1), past), b.mul(2).sub(c))
      .toVar()
    const d = one()
      .w.greaterThan(0.5)
      .select(at(i.add(2), past), c.mul(2).sub(b))
      .toVar()
    const v = c.sub(a).mul(0.5)
    const w = d.sub(b).mul(0.5)
    const e = b.sub(c)
    const p = b.add(
      k.mul(
        v.add(
          k.mul(
            e
              .mul(-3)
              .sub(v.mul(2))
              .sub(w)
              .add(k.mul(e.mul(2).add(v).add(w))),
          ),
        ),
      ),
    )
    const t = v.add(
      k.mul(
        e
          .mul(-6)
          .sub(v.mul(4))
          .sub(w.mul(2))
          .add(k.mul(e.mul(6).add(v.mul(3)).add(w.mul(3)))),
      ),
    )
    return { p, t: t.add(vec3(0, 1e-6, 0)).normalize() }
  }
  m.positionNode = Fn((builder: N) => {
    const g = attribute('position', 'vec3')
    const side = vec3(two().x, 0, two().y)
    const put = (past: number, light: boolean) => {
      const { p, t } = curve(past, g.z)
      const x = beside(t, side).toVar()
      const y = cross(t, x)
      const out = x.mul(g.x).add(y.mul(g.y))
      if (light) normalLocal.assign(out)
      // Cut ends are bound and rounded.
      const tip = one()
        .z.oneMinus()
        .mul(smoothstep(0.12, 0, g.z))
        .add(
          one()
            .w.oneMinus()
            .mul(smoothstep(0.88, 1, g.z)),
        )
      return p.add(out.mul(one().y).mul(tip.mul(-0.75).add(1)))
    }
    if (builder.needsPreviousData()) positionPrevious.assign(put(1, false))
    return put(0, true)
  })()
  // Three strands twisted around each other, drawn rather than modelled.
  const g = attribute('position', 'vec3')
  const along = points.element(one().x.toUint().mul(VEC4S)).w.add(g.z.mul(two().w))
  const where = varying(vec4(g.x, g.y, along, one().y))
  const seed = varying(two().z)
  const turn = where.y.atan(where.x).div(Math.PI * 2)
  const strand = fract(turn.add(where.z.div(where.w.mul(7.5))).mul(3))
  const high = sin(strand.mul(Math.PI)).toVar()
  const fiber = noiseAt(vec2(strand.mul(0.12), where.z.mul(9)).add(seed.mul(7))).x
  m.colorNode = mix(vec3(0.07, 0.045, 0.022), vec3(0.44, 0.33, 0.19), high.max(0).pow(0.7)).mul(fiber.mul(0.7).add(0.62))
  m.roughnessNode = float(0.95)
  return m
}

function chainMaterial(points: N): THREE.NodeMaterial {
  const m = new SurfaceMaterial({ roughness: 0.5, metalness: 0.85, traits: { rim: 0.2 } })
  m.name = 'chain'
  const along = (x: N, past: number): N => {
    const k = x.clamp(0, one().w)
    const i = k.floor().min(one().w.sub(1))
    const b = one().x.add(i).toUint().mul(VEC4S).add(past)
    // Beyond an end, links go on in a straight line.
    return mix(points.element(b).xyz, points.element(b.add(VEC4S)).xyz, x.sub(i))
  }
  m.positionNode = Fn((builder: N) => {
    const g = attribute('position', 'vec3')
    const n = attribute('normal', 'vec3')
    const side = vec3(two().x, 0, two().y)
    const put = (past: number, light: boolean) => {
      const a = along(one().z.sub(two().w), past).toVar()
      const b = along(one().z.add(two().w), past).toVar()
      const t = b
        .sub(a)
        .add(vec3(0, 1e-6, 0))
        .normalize()
        .toVar()
      const x0 = beside(t, side).toVar()
      const y0 = cross(t, x0).toVar()
      // Every other link is turned a quarter, and none sits perfectly.
      const tilt = two()
        .z.mul(Math.PI / 2)
        .add(sin(one().z.mul(12.9)).mul(0.22))
        .add(0.4)
      const x = x0.mul(cos(tilt)).add(y0.mul(sin(tilt)))
      const y = y0.mul(cos(tilt)).sub(x0.mul(sin(tilt)))
      if (light) normalLocal.assign(x.mul(n.x).add(y.mul(n.y)).add(t.mul(n.z)))
      return a
        .add(b)
        .mul(0.5)
        .add(x.mul(g.x).add(y.mul(g.y)).add(t.mul(g.z)).mul(one().y))
    }
    if (builder.needsPreviousData()) positionPrevious.assign(put(1, false))
    return put(0, true)
  })()
  const g = attribute('position', 'vec3')
  const spot = noiseAt(varying(vec2(g.x.add(g.y.mul(0.7)), g.z.add(one().z.mul(3.7))).mul(0.045))).toVar()
  const rust = smoothstep(0.52, 0.72, spot.y)
  m.colorNode = mix(vec3(0.16, 0.16, 0.175).mul(spot.x.mul(0.8).add(0.6)), vec3(0.16, 0.07, 0.03), rust.mul(0.8))
  m.roughnessNode = mix(float(0.42), 0.9, rust)
  m.metalnessNode = mix(float(0.9), 0.2, rust)
  return m
}
