import type { RenderService } from '@gf/render'
import { horizonDrop, noiseAt, SurfaceMaterial } from '@gf/render'
import {
  attribute,
  cameraViewMatrix,
  clamp,
  dFdx,
  dFdy,
  dot,
  exp,
  exp2,
  Fn,
  float,
  floor,
  fract,
  If,
  int,
  ivec2,
  length,
  log2,
  max,
  mix,
  type N,
  normalize,
  positionPrevious,
  positionWorld,
  pow,
  saturate,
  smoothstep,
  sRGBTransferEOTF,
  storage,
  struct,
  texture,
  textureLoad,
  uniform,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { GROUND_KINDS } from '../source.ts'
import type { GroundKind } from '../types.ts'
import { ATLAS_COLS, type TileAtlas } from './atlas.ts'
import type { FarLight } from './far-light-map.ts'
import { CELLS, MAP, TEXELS, VERTS } from './grid.ts'
import { COLOR_RANGE, type GroundStack } from './ground-stack.ts'
import type { GroundPalette } from './palette.ts'
import { holdsPrints, PRINT_DEPTH, type Prints, printShade } from './prints.ts'
import { SHORE } from './shape.ts'

const id = (k: GroundKind) => GROUND_KINDS.indexOf(k)

/** Shader inputs that change while the game runs. */
export interface LandUniforms {
  /** Same number the quadtree uses, so tiles finish blending exactly where the next level begins. */
  detail: N
  /** Color of each ground kind. */
  ground: N
  broadleaf: N
  conifer: N
  snow: N
  cliff: N
  /** Meters from the eye where drawn trees give way to painted forest. */
  canopyFrom: N
  /** Height of the painted forest above the ground. */
  canopyHeight: N
  /** Meters at which a texture eight meters wide still looks sharp on this screen. */
  crisp: N
  /** How overgrown each ground kind looks from a distance, 0..1, and how well it keeps footprints. */
  traits: N
}

/** Kinds of ground that carry bushes, tussocks, and stones, too small to draw from far away. */
const WILD: Partial<Record<GroundKind, number>> = {
  grass: 0.8,
  meadow: 0.55,
  forest: 1,
  needles: 0.8,
  moss: 0.9,
  dirt: 0.35,
  marsh: 0.7,
  tundra: 0.8,
  crops: 0.1,
  desert: 0.3,
}

export function landUniforms(): LandUniforms {
  return {
    detail: uniform(3.5),
    ground: uniformArray(
      GROUND_KINDS.map(() => new THREE.Color()),
      'color',
    ),
    broadleaf: uniform(new THREE.Color()),
    conifer: uniform(new THREE.Color()),
    snow: uniform(new THREE.Color()),
    cliff: uniform(new THREE.Color()),
    canopyFrom: uniform(420),
    canopyHeight: uniform(8),
    crisp: uniform(20),
    traits: uniformArray(
      GROUND_KINDS.map((k) => new THREE.Vector2(WILD[k] ?? 0, holdsPrints(k))),
      'vec2',
    ),
  }
}

export function setLandColors(u: LandUniforms, p: GroundPalette) {
  for (const [i, k] of GROUND_KINDS.entries()) u.ground.array[i].set(p.ground[k])
  u.broadleaf.value.set(p.broadleaf)
  u.conifer.value.set(p.conifer)
  u.snow.value.set(p.snow)
  u.cliff.value.set(p.cliff)
}

/** What the vertex stage hands to the fragment stage. */
export interface LandVertex {
  position: N
  /** 0 is this tile's own shape, 1 is its parent's. */
  morph: N
  /** Texture coordinates in the atlas, for this tile and for its parent. */
  uv: N
  uvParent: N
  /** Meters from the eye. */
  distance: N
}

/** Where a point of a tile lives in the atlas. `t` is 0..1 across the tile. */
export const atlasUv = (atlas: TileAtlas, slot: N, t: N): N => {
  const col = slot.mod(ATLAS_COLS)
  const row = floor(slot.div(ATLAS_COLS))
  return vec2(col, row).mul(TEXELS).add(t.mul(MAP)).add(0.5).div(vec2(atlas.width, atlas.height))
}

/** How far a tile has blended into its parent's shape, for a vertex `away` meters from the eye. */
export const morphAt = (u: LandUniforms, size: N, away: N, appear: N): N => {
  const reach = size.mul(u.detail)
  return max(smoothstep(reach.mul(0.72), reach.mul(0.96), away), appear.oneMinus())
}

/** Places a grid vertex on the land, blended between levels and bent over the horizon. */
export function landVertex(render: RenderService, atlas: TileAtlas, u: LandUniforms): LandVertex {
  const env = render.environment
  const tile: N = attribute('aTile', 'vec4')
  const blend: N = attribute('aBlend', 'vec4')
  const grid: N = attribute('position', 'vec3')
  const slot = tile.w
  const size = tile.z
  const verts = storage(atlas.verts, 'vec2', atlas.verts.count).toReadOnly()
  const h = verts.element(
    slot
      .mul(VERTS * VERTS)
      .add(grid.z.mul(VERTS))
      .add(grid.x)
      .toInt(),
  )
  const t = grid.xz.div(CELLS)
  const xz = tile.xy.add(t.mul(size))

  // Distance to the parent's surface, which neighbors share exactly, so both sides of a seam agree.
  const away = length(vec3(xz.x, h.y, xz.y).sub(env.u.eye))
  const morph = morphAt(u, size, away, blend.w)
  const uv = atlasUv(atlas, slot, t)
  const uvParent = atlasUv(atlas, blend.x, blend.yz.add(t).mul(0.5))

  const y = mix(h.x, h.y, morph)
    .add(
      canopyShare(
        mix(texture(atlas.texture, uv).depth(0).level(0).z, texture(atlas.texture, uvParent).depth(0).level(0).z, morph),
        away,
        u,
      ).mul(u.canopyHeight),
    )
    .sub(grid.y.mul(size.mul(0.035).add(0.5)))
    .sub(horizonDrop(xz.sub(env.u.eye.xz)))
  return {
    position: vec3(xz.x, y, xz.y),
    morph: varying(morph, 'vMorph'),
    uv: varying(uv, 'vTileUv'),
    uvParent: varying(uvParent, 'vParentUv'),
    distance: varying(away, 'vAway'),
  }
}

/** How much a spot is covered by painted forest, which stands in where trees are too far to draw. */
const canopyShare = (cover: N, away: N, u: LandUniforms): N =>
  saturate(cover.sub(0.16).mul(1.9)).mul(smoothstep(u.canopyFrom.mul(0.8), u.canopyFrom.mul(1.25), away))

/** Broad drifts of light and dark, warm and cool, so no large area is one flat color. Multiply colors by it. */
export const landTone = (wide: N, flat = false): N => {
  const read = (p: N) => (flat ? noiseAt(p, 0) : noiseAt(p))
  const drift = read(wide.div(1024))
    .x.mul(0.55)
    .add(read(wide.div(128)).y.mul(0.45))
    .sub(0.5)
  return drift
    .mul(0.75)
    .add(1)
    .mul(mix(vec3(0.95, 1, 1.03), vec3(1.09, 0.99, 0.86), saturate(drift.mul(2.2).add(0.45))))
}

/** How far, in texels, to bend the borders between kinds of ground, which are stored on a plain grid. */
export const kindWarp = (wide: N): N =>
  noiseAt(wide.div(16), 0)
    .xy.add(noiseAt(wide.div(4), 0).xy.mul(0.5))
    .sub(0.75)
    .mul(2.6)

const Shaded = struct({ color: 'vec4', normal: 'vec4', glow: 'vec4' })

export interface LandMaterialParts {
  /** One layer per entry of `GROUND_KINDS`, and extra ones for the distance. */
  stack: GroundStack
  light: FarLight
  /** Footprints, or null to leave them out. */
  prints: Prints | null
}

/** The look of the ground. */
export function landMaterial(render: RenderService, atlas: TileAtlas, u: LandUniforms, parts: LandMaterialParts): SurfaceMaterial {
  const env = render.environment
  const { stack, light, prints } = parts
  const layerOf = (name: string, or: GroundKind) => int(stack.names.includes(name) ? stack.names.indexOf(name) : id(or))
  const rockLayer = layerOf('rock', 'rock')
  const cragLayer = layerOf('crag', 'rock')
  const brushLayer = layerOf('brush', 'moss')
  const v = landVertex(render, atlas, u)
  const m = new SurfaceMaterial({ roughness: 1, metalness: 0, traits: { rim: 0, cel: 0.22 } })
  m.name = 'land'
  m.positionNode = Fn(() => {
    const p = v.position.toVar()
    // Tiles don't move, so motion vectors come from the camera alone.
    positionPrevious.assign(p)
    return p
  })()

  const shaded = Fn(() => {
    const dist = v.distance.toVar()
    const both = (layer: number) => mix(texture(atlas.texture, v.uv).depth(layer), texture(atlas.texture, v.uvParent).depth(layer), v.morph)
    const maps = both(0).toVar()
    const packed1 = both(1).toVar()
    const tint = vec4(sRGBTransferEOTF(packed1.rgb), packed1.a).toVar()
    const tilt = maps.xy.sub(127.5 / 255).mul(255 / 127)
    const land = vec3(tilt.x, dot(tilt, tilt).oneMinus().max(0.004).sqrt(), tilt.y).normalize().toVar()
    /** Meters above the nearest water. Negative is under it. */
    const above = maps.w.mul(255).sub(128).div(SHORE).toVar()
    // The planet's curve moves far ground down on screen only.
    const y = positionWorld.y.add(horizonDrop(positionWorld.xz.sub(env.u.eye.xz))).toVar()

    const wide = positionWorld.xz.add(env.u.originNoise.xz).toVar()
    const near = positionWorld.xz.add(env.u.originTile.xz).toVar()
    const n1024 = noiseAt(wide.div(1024)).toVar()
    const n128 = noiseAt(wide.div(128)).toVar()
    const n16 = noiseAt(wide.div(16)).toVar()
    const drift = n1024.x.mul(0.55).add(n128.y.mul(0.45)).sub(0.5).toVar()

    // Broken rock looks alike at any size, so its pattern grows with distance and cliffs keep their texture for miles.
    // Grass doesn't. It stays at true size and gives way to bushes and patches of color.
    const zoom = log2(dist.div(u.crisp).max(1)).mul(0.5).min(3.999).toVar()
    const step = floor(zoom)
    const w0 = exp2(step.mul(2)).mul(8).toVar()
    const between = smoothstep(0.15, 0.85, fract(zoom)).toVar()
    // Turning the wider pattern keeps the two from lining up. The angle maps the grid onto itself when the origin moves.
    const turn = (p: N) => vec2(p.x.add(p.y), p.y.sub(p.x))
    const [ax, ay] = [dFdx(near).toVar(), dFdy(near).toVar()]
    const dy = vec2(dFdx(y), dFdy(y)).toVar()

    const read = (t: THREE.Texture, layer: N, at: N, gx: N, gy: N): N => texture(t, at).depth(layer).grad(gx, gy)
    /** Color as a multiple of the surface's average, and height. */
    const tone = (layer: N, at: N, gx: N, gy: N): N =>
      read(stack.color, layer, at, gx, gy).mul(vec4(COLOR_RANGE, COLOR_RANGE, COLOR_RANGE, 1))
    /** Slope along U and V, roughness, and occlusion. */
    const shape = (layer: N, at: N, gx: N, gy: N): N => {
      const s = read(stack.shape, layer, at, gx, gy).toVar()
      const n = s.xy.mul(2).sub(1).toVar()
      return vec4(n.div(dot(n, n).oneMinus().max(0.06).sqrt()), s.zw)
    }

    /** One kind of ground at true size. */
    const soft = (layer: N) => {
      const [p0, x0, y0] = [near.div(4), ax.div(4), ay.div(4)]
      // The same texture again, wider and turned, breaks up the repeats.
      const [p1, x1, y1] = [turn(near).div(16), turn(ax).div(16), turn(ay).div(16)]
      const c = tone(layer, p0, x0, y0).toVar()
      const close = c.rgb.mul(mix(vec3(1), tone(layer, p1, x1, y1).rgb, 0.45))
      return {
        // Seen from a height, a pattern that repeats every few meters turns into wallpaper.
        color: mix(close, vec3(1), smoothstep(1, 5, dist.div(u.crisp)).mul(0.75)),
        height: c.a,
        shape: shape(layer, p0, x0, y0).toVar(),
      }
    }
    /** Rock at whatever size suits the distance. */
    const stony = (p: N, gx: N, gy: N) => {
      const layer = step.lessThan(0.5).select(rockLayer, cragLayer)
      const [p0, x0, y0] = [p.div(w0), gx.div(w0), gy.div(w0)]
      // Shifted, so the bigger pattern isn't centered on the smaller one.
      const [p1, x1, y1] = [p0.div(4).add(vec2(0.37, 0.61)), x0.div(4), y0.div(4)]
      const c = mix(tone(layer, p0, x0, y0), tone(cragLayer, p1, x1, y1), between).toVar()
      const s0 = shape(layer, p0, x0, y0).toVar()
      const s1 = shape(cragLayer, p1, x1, y1).toVar()
      return {
        color: c.rgb,
        height: c.a,
        // The bigger shapes are always there underneath.
        shape: vec4(s0.xy.mul(between.oneMinus()).add(s1.xy.mul(between.mul(0.6).add(0.4))), mix(s0.zw, s1.zw, between)).toVar(),
      }
    }

    // --- soft ground ---
    const color = vec3(0).toVar()
    const bump = vec3(0).toVar()
    const orm = vec3(0).toVar()
    const total = float(1e-4).toVar()
    const traits = vec2(0).toVar()
    /** Close up each kind keeps its own color. From afar they melt together. */
    const melt = smoothstep(10, 90, dist).toVar()
    const add = (kind: N, weight: N) => {
      const s = soft(kind)
      // Taller parts of a texture win where two kinds meet: pebbles poke through grass, not fade into it.
      const w = weight.mul(exp(s.height.mul(5))).toVar()
      const base = mix(u.ground.element(kind).rgb, tint.rgb, melt)
      // Wind ripples sand only in places, and waves smooth it.
      const rippled = smoothstep(0.38, 0.66, n16.x)
        .mul(smoothstep(0.3, 1.6, above))
        .mul(0.85)
        .add(0.15)
      const depth = kind
        .equal(int(id('sand')))
        .select(rippled, float(1))
        .toVar()
      color.addAssign(mix(vec3(1), s.color, depth).mul(base).mul(w))
      bump.addAssign(vec3(s.shape.x, 0, s.shape.y).mul(depth.mul(w)))
      orm.addAssign(vec3(s.shape.wz, s.height).mul(w))
      traits.addAssign(u.traits.element(kind).mul(w))
      total.addAssign(w)
    }
    const kindAt = (p: N): N => textureLoad(atlas.texture, ivec2(p)).depth(2).x.mul(255).add(0.5).toInt()
    const texel = v.uv.mul(vec2(atlas.width, atlas.height)).sub(0.5).toVar()
    const corner = floor(texel.add(0.5).div(TEXELS)).mul(TEXELS).toVar()
    If(dist.lessThan(240), () => {
      // Wavy borders between kinds, instead of the grid they are stored on.
      const at = clamp(texel.add(kindWarp(wide)), corner, corner.add(MAP - 0.01)).toVar()
      const i = floor(at).toVar()
      const f = at.sub(i).toVar()
      const [k0, k1, k2, k3] = [vec2(0, 0), vec2(1, 0), vec2(0, 1), vec2(1, 1)].map((o) => kindAt(i.add(o)).toVar())
      const a = f.x.oneMinus().mul(f.y.oneMinus()).toVar()
      const b = f.x.mul(f.y.oneMinus()).toVar()
      const c = f.x.oneMinus().mul(f.y).toVar()
      const d = f.x.mul(f.y).toVar()
      // Merge equal corners, so uniform ground reads its textures once.
      If(k3.equal(k0), () => {
        a.addAssign(d)
        d.assign(0)
      })
        .ElseIf(k3.equal(k1), () => {
          b.addAssign(d)
          d.assign(0)
        })
        .ElseIf(k3.equal(k2), () => {
          c.addAssign(d)
          d.assign(0)
        })
      If(k2.equal(k0), () => {
        a.addAssign(c)
        c.assign(0)
      }).ElseIf(k2.equal(k1), () => {
        b.addAssign(c)
        c.assign(0)
      })
      If(k1.equal(k0), () => {
        a.addAssign(b)
        b.assign(0)
      })
      for (const [k, w] of [
        [k0, a],
        [k1, b],
        [k2, c],
        [k3, d],
      ])
        If(w.greaterThan(0.03), () => add(k, w))
    }).Else(() => add(kindAt(texel.add(0.5)), float(1)))
    color.divAssign(total)
    bump.divAssign(total)
    orm.divAssign(total)
    // --- bushes, tussocks, and stones too small to draw, seen from afar ---
    traits.divAssign(total)
    const scrub = traits.x
      .mul(smoothstep(0.7, 2.2, dist.div(u.crisp)))
      .mul(n128.x.sub(0.5).mul(0.8).add(0.85))
      .toVar()
    If(scrub.greaterThan(0.02), () => {
      const far = smoothstep(4, 14, dist.div(u.crisp)).toVar()
      const growth = vec3(0).toVar()
      const lean = vec2(0).toVar()
      const open = float(0).toVar()
      If(far.lessThan(0.99), () => {
        const [p0, x0, y0] = [near.div(32), ax.div(32), ay.div(32)]
        const s = shape(brushLayer, p0, x0, y0).toVar()
        const w = far.oneMinus()
        growth.addAssign(tone(brushLayer, p0, x0, y0).rgb.mul(w))
        lean.addAssign(s.xy.mul(w))
        open.addAssign(s.w.mul(w))
      })
      If(far.greaterThan(0.01), () => {
        // From afar dozens of copies show at once, and rows of them look like wallpaper.
        // Each stretch of land reads another part of the pattern and melts into the next.
        const stretch = n1024.y.mul(11).add(n128.y.mul(2)).toVar()
        const next = smoothstep(0.2, 0.8, fract(stretch)).toVar()
        const [x1, y1] = [turn(ax).div(128), turn(ay).div(128)]
        for (const [i, share] of [
          [0, next.oneMinus()],
          [1, next],
        ] as [number, N][]) {
          const part = floor(stretch).add(i)
          const p1 = turn(near)
            .div(128)
            .add(vec2(part.mul(0.7549), part.mul(0.5698)))
            .toVar()
          const s = shape(brushLayer, p1, x1, y1).toVar()
          const w = far.mul(share).toVar()
          growth.addAssign(tone(brushLayer, p1, x1, y1).rgb.mul(w))
          lean.addAssign(vec2(s.x.sub(s.y), s.x.add(s.y)).mul(0.7).mul(w))
          open.addAssign(s.w.mul(0.5).add(0.5).mul(w))
        }
      })
      const k = saturate(scrub)
      color.mulAssign(mix(vec3(1), growth, k))
      bump.addAssign(vec3(lean.x, 0, lean.y).mul(k).mul(0.7))
      orm.x.mulAssign(mix(1, open, k))
    })
    // Open sand and stone have only broad shading to show at this range.
    const mottle = n16.y
      .mul(0.5)
      .add(noiseAt(turn(wide).div(64)).x.mul(0.5))
      .sub(0.5)
    color.mulAssign(
      mottle
        .mul(smoothstep(12, 70, dist))
        .mul(mix(0.55, 0.25, saturate(scrub)))
        .add(1),
    )
    color.mulAssign(landTone(wide))

    // --- cliffs, textured from the side so nothing stretches ---
    const cliff = smoothstep(0.78, 0.62, land.y.add(n16.x.sub(0.5).mul(0.16)).add(n128.x.sub(0.5).mul(0.12))).toVar()
    If(cliff.greaterThan(0.01), () => {
      const side = land.xz.mul(land.xz)
      const facing = side.x.div(side.x.add(side.y).max(1e-4))
      const wx = smoothstep(0.32, 0.68, facing).toVar()
      const face = vec3(0).toVar()
      const cut = vec3(0).toVar()
      const rest = vec3(0).toVar()
      If(wx.greaterThan(0.01), () => {
        const s = stony(vec2(near.y, y), vec2(ax.y, dy.x), vec2(ay.y, dy.y))
        face.addAssign(s.color.mul(wx))
        cut.addAssign(vec3(0, s.shape.y, s.shape.x).mul(wx))
        rest.addAssign(vec3(s.shape.wz, s.height).mul(wx))
      })
      If(wx.lessThan(0.99), () => {
        const s = stony(vec2(near.x, y), vec2(ax.x, dy.x), vec2(ay.x, dy.y))
        const wz = wx.oneMinus()
        face.addAssign(s.color.mul(wz))
        cut.addAssign(vec3(s.shape.x, s.shape.y, 0).mul(wz))
        rest.addAssign(vec3(s.shape.wz, s.height).mul(wz))
      })
      // Bands of harder and softer stone, tilted a little and broken up.
      const bed = y.add(n1024.y.mul(140)).add(n128.x.mul(22))
      const bands = noiseAt(vec2(bed.div(256), 0.37))
        .x.mul(0.6)
        .add(noiseAt(vec2(bed.div(61), 0.81)).y.mul(0.4))
      const stone = u.cliff
        .mul(face)
        .mul(bands.mul(0.9).add(0.56))
        .mul(mix(vec3(1.05, 1, 0.94), vec3(0.93, 0.98, 1.06), n128.y))
      // Rain streaks and lichen keep it from being one gray.
      const streak = noiseAt(vec2(near.x.add(near.y).div(32), y.div(512))).x
      const wx2 = cliff
      color.assign(mix(color, stone.mul(streak.mul(0.5).add(0.75)), wx2))
      bump.assign(mix(bump, cut.mul(1.25), wx2))
      orm.assign(mix(orm, rest, wx2))
    })

    const ao = orm.x.toVar()
    const rough = orm.y.toVar()
    const relief = orm.z.toVar()
    const glow = vec3(0).toVar()
    /** How much of the fine normal to keep. Patterns stretched over kilometers shouldn't tilt mountains. */
    const keep = mix(float(1).div(dist.div(700).add(1)), float(1).div(dist.div(9000).add(1)), cliff)
      .mul(0.9)
      .toVar()

    // --- forest too far away to draw ---
    const canopy = canopyShare(maps.z, dist, u).toVar()
    /** How much of the painted forest shows here, and how near the top of a crown this is. */
    const woods = float(0).toVar()
    const crest = float(0).toVar()
    If(canopy.greaterThan(0.01), () => {
      const crown = (p: N) =>
        noiseAt(p.div(128))
          .z.mul(0.65)
          .add(noiseAt(p.div(64).add(0.37)).z.mul(0.35))
          .oneMinus()
      const here = crown(wide).toVar()
      const e = 1.6
      const lean = vec2(crown(wide.add(vec2(e, 0))), crown(wide.add(vec2(0, e))))
        .sub(here)
        .negate()
      const kind = saturate(tint.a.add(n128.x.sub(0.5).mul(0.9)))
      const leaf = mix(u.broadleaf, u.conifer, kind)
        .mul(mix(0.32, 1.25, here))
        .mul(drift.mul(0.9).add(1))
      // Clearings and ragged edges.
      const w = saturate(canopy.mul(1.5).add(here.sub(0.5).mul(0.9)).add(n16.y.sub(0.5).mul(0.5)))
      color.assign(mix(color, leaf, w))
      bump.assign(mix(bump, vec3(lean.x, 0, lean.y).mul(3.2), w))
      ao.assign(mix(ao, here.mul(0.75).add(0.25), w))
      rough.assign(mix(rough, 0.9, w))
      cliff.mulAssign(w.oneMinus())
      woods.assign(w)
      crest.assign(here)
    })

    const state = render.ground.sample(positionWorld)

    // --- water's edge ---
    const swash = n16.x.sub(0.5).mul(0.5)
    const soaked = smoothstep(0.75, 0.05, above.add(swash)).mul(smoothstep(900, 300, dist))
    const rain = env.u.wetness.mul(cliff.mul(0.4).oneMinus())
    const wet = saturate(max(max(soaked, state.wet), rain)).toVar()
    // Wet ground is darker and richer, because light bounces around inside the film of water.
    color.assign(mix(color, pow(color, vec3(1.18)).mul(0.62), wet))
    // A film needs air above it to shine. On the bottom of the sea, it would mirror the clouds.
    const film = smoothstep(-0.25, -0.03, above).toVar()
    rough.assign(mix(mix(rough, 1, film.oneMinus().mul(0.7)), 0.42, wet.mul(film).mul(0.8)))
    const puddle = smoothstep(0.62, 0.9, wet.add(relief.oneMinus().mul(0.3)).add(n16.y.sub(0.5).mul(0.5)).sub(0.15))
      .mul(smoothstep(0.97, 0.995, land.y))
      .mul(smoothstep(120, 60, dist))
      .mul(film)
      .toVar()
    rough.assign(mix(rough, 0.05, puddle))
    bump.mulAssign(puddle.oneMinus())
    color.mulAssign(puddle.mul(0.45).oneMinus())

    // --- magic and weather ---
    // Grass laid flat is pale where it leans away from the eye and dark where it leans toward it, like the stripes of a mown lawn.
    const stripe = dot(state.push, normalize(positionWorld.xz.sub(env.u.eye.xz)))
    color.mulAssign(state.press.mul(traits.x).mul(stripe.mul(0.75).add(0.4)).add(1))
    color.assign(mix(color, color.mul(vec3(0.55, 1.05, 0.4)).add(vec3(0.008, 0.022, 0.004)), state.growth.mul(0.7)))
    const burnt = saturate(state.char.mul(1.25).add(n16.x.sub(0.5).mul(state.char)))
    color.assign(mix(color, vec3(0.018, 0.016, 0.015).mul(relief.mul(1.4).add(0.5)), burnt))
    rough.assign(mix(rough, 0.96, burnt))
    const flicker = noiseAt(wide.div(4).add(env.u.time.mul(vec2(0.02, 0.013)))).x
    const ember = pow(saturate(state.heat.mul(flicker.mul(0.9).add(1.05)).sub(relief.mul(0.75))), 2)
    glow.addAssign(
      mix(vec3(1, 0.09, 0.008), vec3(1, 0.5, 0.12), ember)
        .mul(ember)
        .mul(8)
        .mul(env.u.display),
    )

    // --- snow ---
    const up = normalize(land.add(bump.mul(keep.mul(0.5)))).y
    const drifted = n128.x.mul(0.55).add(n16.y.mul(0.3)).add(relief.mul(0.25)).sub(0.55)
    const fall = env.u.snow
    // Settles on flat ground first, fills hollows, and slides off what is steep.
    const lies = smoothstep(0.45, 0.8, up.add(drifted.mul(0.35)))
    const snow = saturate(
      fall
        .mul(2.4)
        .sub(0.35)
        .add(drifted.mul(fall.oneMinus().mul(1.6).add(0.25)))
        .mul(lies)
        .mul(1.35),
    ).toVar()
    // On the far forest it caps the crowns. The gaps stay dark, or woods and fields would be the same white.
    const caps = smoothstep(0.45, 0.95, crest.add(fall.mul(0.12))).mul(0.62)
    snow.assign(mix(snow, snow.mul(caps), woods))
    snow.mulAssign(smoothstep(-0.05, 0.25, above.add(swash.mul(0.4))))
    snow.mulAssign(saturate(state.heat.mul(4)).oneMinus().mul(burnt.mul(0.85).oneMinus()))
    // Feet and blasts press it flat, down to the ground where they've been often.
    const trodden = state.press.mul(snow)
    const cover = saturate(snow.mul(1.2).sub(trodden.mul(0.75)))
    const packed = mix(u.snow, u.snow.mul(vec3(0.74, 0.82, 0.93)), trodden)
    const sparkle = pow(noiseAt(near.div(2)).w, 24)
      .mul(pow(noiseAt(near.div(1)).w, 6))
      .mul(smoothstep(24, 3, dist))
    const crust = n16.x.sub(0.5).mul(0.06).add(1)
    color.assign(mix(color, packed.mul(crust), cover))
    bump.assign(mix(bump, bump.mul(0.18).add(vec3(n16.x.sub(n16.y), 0, n16.y.sub(0.5)).mul(0.12)), cover))
    rough.assign(mix(rough, mix(0.62, 0.22, sparkle), cover))
    ao.assign(mix(ao, 1, cover.mul(0.8)))

    if (prints) {
      const firm = max(traits.y.mul(cliff.oneMinus()), cover).toVar()
      If(firm.greaterThan(0.05).and(dist.lessThan(36)), () => {
        const p = prints
          .sample(positionWorld.xz, ax, ay, normalize(env.u.eye.sub(positionWorld)))
          .mul(firm)
          .toVar()
        const depth = p.x
        color.mulAssign(printShade(depth, cover))
        bump.addAssign(vec3(p.y, 0, p.z))
        ao.mulAssign(saturate(depth.div(PRINT_DEPTH)).mul(0.45).oneMinus())
      })
    }

    const rime = saturate(state.frost.mul(1.3).add(drifted.mul(0.5)).sub(0.1)).mul(cover.oneMinus())
    color.assign(mix(color, vec3(0.62, 0.78, 0.92), rime.mul(0.72)))
    rough.assign(mix(rough, 0.3, rime))
    glow.addAssign(vec3(0.05, 0.16, 0.3).mul(pow(state.frost, 3)).mul(0.25))

    const n = normalize(land.add(bump.mul(keep)))
    // Far off, the ground itself knows where the woods are. Painted forest shows their tops, which stand in the open.
    const shady = mix(render.canopy.beyond(positionWorld, maps.z), 1, woods)
    const open = light.openSky(positionWorld.xz).mul(shady)
    return Shaded(vec4(color, rough), vec4(n, ao.mul(open)), vec4(glow, cover))
  })().toVar('landShaded')

  const surface = shaded.get('color')
  const shape = shaded.get('normal')
  m.colorNode = vec4(surface.rgb, 1)
  m.roughnessNode = clamp(surface.w, 0.04, 1)
  m.normalNode = cameraViewMatrix.mul(vec4(shape.xyz, 0)).xyz.normalize()
  m.aoNode = shape.w
  m.emissiveNode = shaded.get('glow').rgb
  // Snow glows a little where light passes through its crystals.
  m.traits.scatter = vec3(0.35, 0.55, 0.9).mul(shaded.get('glow').w).mul(0.5)
  return m
}

/** Draws nothing, and casts the shadows of nearby ground. */
export function landShadowMaterial(render: RenderService, atlas: TileAtlas, u: LandUniforms): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ colorWrite: false, depthWrite: false })
  m.positionNode = landVertex(render, atlas, u).position
  return m
}
