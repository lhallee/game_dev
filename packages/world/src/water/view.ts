import { type Game, mod } from '@gf/core'
import { horizonDrop, noiseAt, type PlanarReflection, type RenderService } from '@gf/render'
import { exp, Fn, float, If, length, max, min, type N, output, positionWorld, smoothstep, vec2, vec4 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import type { TileAtlas } from '../terrain/atlas.ts'
import type { FarLight } from '../terrain/far-light-map.ts'
import { VERTS } from '../terrain/grid.ts'
import type { LandUniforms } from '../terrain/material.ts'
import type { LandNode } from '../terrain/quadtree.ts'
import { type GridArrays, TileMesh } from '../terrain/tile-mesh.ts'
import { WaterSight } from './in-sight.ts'
import { type WaterLook, type WaterName, waters } from './look.ts'
import { DRIFTS, throughWater, type WaterUniforms, waterLight, waterMaterial, waterUniforms } from './material.ts'
import { PATTERN } from './pattern.ts'
import { TOUCH_CELLS } from './touch.ts'
import { Wakes } from './wakes.ts'
import type { Water } from './water.ts'
import { WaveShader } from './waves-shader.ts'

export interface WaterViewOptions {
  /** Color and clarity of the sea. Default 'sea'. */
  sea?: WaterName | WaterLook
  /** The same for lakes and rivers. Default 'lake'. */
  inland?: WaterName | WaterLook
  /** Draw the world again for sharp reflections. Default: when the quality level has reflections on. */
  mirror?: boolean
}

const PER_TILE = VERTS * VERTS
/** Tiles whose water slopes. Level water needs no slot, so open sea uses none. */
const SLOTS = 256
/** Meters from the camera within which water is worth a mirror image. */
const MIRROR_REACH = 5000

/** Draws every ocean, lake, and river in view with a single call. */
export class WaterView {
  readonly uniforms: WaterUniforms = waterUniforms()
  readonly mesh: WaterMesh
  readonly mirror: PlanarReflection
  /** Height of the water that the mirror stands for, or null when there is none in view. */
  mirrorLevel: number | null = null
  private readonly game: Game
  private readonly render: RenderService
  private readonly water: Water
  private readonly waves = new WaveShader()
  private readonly verts: THREE.StorageBufferAttribute
  private readonly free: number[] = []
  private readonly owners = new Map<LandNode, { version: number; frame: number }>()
  private readonly plane = new THREE.Object3D()
  private readonly touch: THREE.DataTexture
  private readonly wakes: Wakes
  private readonly pattern: THREE.DataTexture
  private readonly dryFog: N
  private readonly forced: boolean | undefined
  private readonly sight: WaterSight
  private readonly near: LandNode[] = []
  private frame = 0

  constructor(
    game: Game,
    water: Water,
    atlas: TileAtlas,
    land: LandUniforms,
    light: FarLight,
    grid: GridArrays,
    pattern: Uint8Array<ArrayBuffer>,
    o: WaterViewOptions,
    heightAt: (x: number, z: number) => number,
  ) {
    this.game = game
    this.sight = new WaterSight(heightAt)
    this.water = water
    const render = (this.render = game.service('render'))
    this.forced = o.mirror
    this.verts = new THREE.StorageBufferAttribute(new Float32Array(SLOTS * PER_TILE * 4), 4)
    for (let i = SLOTS - 1; i >= 0; i--) this.free.push(i)
    this.pattern = data(pattern, PATTERN)
    this.pattern.minFilter = THREE.LinearMipmapLinearFilter
    this.pattern.generateMipmaps = true
    this.pattern.anisotropy = 8
    this.touch = data(water.touch.bytes, TOUCH_CELLS)
    this.wakes = new Wakes(game, water)
    this.setLook(o.sea ?? 'sea', o.inland ?? 'lake')

    this.mirror = render.addMirror(this.plane, { clipBias: 0.25, distortion: 0.75, always: o.mirror === true, resolution: 0.5 })
    this.plane.visible = false
    const material = waterMaterial({
      render,
      atlas,
      land,
      light,
      waves: this.waves,
      water: this.uniforms,
      verts: this.verts,
      pattern: this.pattern,
      touch: this.touch,
      mirror: this.mirror,
    })
    this.mesh = new WaterMesh(grid, material, atlas.slots)
    // After everything solid, so it can see the bottom, and before smoke and spells, so they show in front of it.
    this.mesh.mesh.renderOrder = -10
    this.mirror.hide.push(this.mesh.mesh)
    render.scene.add(this.mesh.mesh)

    // Below the surface, water takes the place of air.
    const u = this.uniforms
    const eye = render.environment.u.eye
    this.dryFog = render.scene.fogNode
    const dry = this.dryFog
    if (dry)
      render.scene.fogNode = Fn(() => {
        const out = vec4(output).toVar()
        const y = positionWorld.y.add(horizonDrop(positionWorld.xz.sub(eye.xz)))
        If(u.under.greaterThan(0.5).and(y.lessThan(u.level)), () => {
          const lit = output.rgb.mul(caustics(render, u.level.sub(y)))
          out.assign(
            vec4(throughWater(lit, length(positionWorld.sub(eye)), u.underAbsorb, u.underScatter.mul(waterLight(render))), output.a),
          )
        }).Else(() => {
          out.assign(dry)
        })
        return out
      })() as any
  }

  /** True when the mirror will draw this frame. */
  get mirrors() {
    return this.mirrorLevel !== null && this.forced !== false && (this.render.quality.reflections || this.forced === true)
  }

  /** Find the nearest level water that shows, for the mirror to lie in. `tiles` are all those around the camera. */
  aim(tiles: LandNode[]) {
    const eye = this.render.view.position
    const { near, sight } = this
    let count = 0
    for (const n of tiles) {
      if (!n.front || n.away >= MIRROR_REACH || !n.data || !(n.data.waterLevel < eye.y)) continue
      // They come in roughly the right order, so each has a few places to move at most.
      let i = count++
      for (; i > 0 && near[i - 1].away > n.away; i--) near[i] = near[i - 1]
      near[i] = n
    }
    near.length = count
    sight.tick()
    this.mirrorLevel = near.find((n) => sight.open(n, eye))?.data?.waterLevel ?? null
  }

  setLook(sea: WaterName | WaterLook, inland: WaterName | WaterLook) {
    const u = this.uniforms
    ;[sea, inland].forEach((w, i) => {
      const look = typeof w === 'string' ? waters[w] : w
      u.absorb[i].value.set(...look.absorb)
      u.scatter[i].value.set(look.scatter)
    })
  }

  /** Forget a tile that is about to unload. */
  release(n: LandNode) {
    if (n.waterSlot < 0) return
    this.free.push(n.waterSlot)
    this.owners.delete(n)
    n.waterSlot = -1
  }

  /** Find the water in view and hand it to the GPU. `tiles` are nearest first. */
  update(dt: number, tiles: LandNode[]) {
    const { water, uniforms: u, mesh, render } = this
    const o = this.game.origin
    const p = render.view.position
    this.frame++

    mesh.begin()
    let uploads = 24
    for (const n of tiles) {
      const d = n.data
      if (!d?.water) continue
      const level = d.waterLevel
      if (Number.isNaN(level)) {
        const own = this.owners.get(n)
        if (own?.version === n.version) own.frame = this.frame
        else if (uploads-- <= 0 || !this.store(n)) continue
      } else if (n.waterSlot >= 0) this.release(n)
      // The parent's water isn't stored for level tiles, because it has the same height.
      mesh.addWater(n, o, n.waterSlot, Number.isNaN(level) ? 0 : level)
    }
    mesh.end()

    // --- mirror ---
    const { mirrorLevel } = this
    this.plane.visible = mirrorLevel !== null && this.forced !== false
    this.plane.position.set(p.x - o.x, (mirrorLevel ?? 0) - o.y, p.z - o.z)
    u.mirrorLevel.value = mirrorLevel ?? -1e5
    // Taller waves dip further below the mirror's plane.
    this.mirror.options.clipBias = 0.05 + water.waves.power * 0.5

    // --- motion ---
    const { waves, touch } = water
    // Things in the world are drawn between the last two steps, so the water must be too.
    this.waves.update(waves, o, (this.game.time.alpha - 1) * this.game.time.fixedDt)
    u.power.value = waves.power
    u.frozen.value = water.frozen
    const heading = Number.isNaN(waves.heading) ? 0 : waves.heading
    const [c, s] = [Math.cos(heading), Math.sin(heading)]
    u.heading.value.set(c, s)
    DRIFTS.forEach(([size, speed], i) => {
      const along = o.x * c + o.z * s - waves.time * speed
      const across = o.z * c - o.x * s
      u.drift[i].value.set(mod(along, size), mod(across, size))
    })
    const f = Number.isNaN(render.focus.x) ? p : render.focus
    touch.follow(f.x, f.z)
    this.wakes.update()
    touch.update(dt)
    u.touch.value.set(touch.x - o.x, touch.z - o.z)
    if (touch.dirty) {
      touch.dirty = false
      this.touch.needsUpdate = true
    }

    // --- eyes under water ---
    const over = water.surfaceAt(p.x, p.z)
    const under = over !== null && p.y < over.height
    u.under.value = under ? 1 : 0
    render.environment.submerged = under
    if (over) {
      const i = Math.abs(over.level) < 0.5 ? 0 : 1
      u.level.value = over.level
      u.underAbsorb.value.copy(u.absorb[i].value)
      u.underScatter.value.copy(u.scatter[i].value)
    }
  }

  private store(n: LandNode): boolean {
    const v = n.data?.waterVerts
    if (!v) return false
    if (n.waterSlot < 0) {
      if (this.free.length === 0) this.evict()
      const slot = this.free.pop()
      if (slot === undefined) return false
      n.waterSlot = slot
    }
    const at = n.waterSlot * PER_TILE * 4
    ;(this.verts.array as Float32Array).set(v, at)
    this.verts.addUpdateRange(at, PER_TILE * 4)
    this.verts.needsUpdate = true
    this.owners.set(n, { version: n.version, frame: this.frame })
    return true
  }

  /** Take back the slots of tiles that haven't been in the picture lately. */
  private evict() {
    const old = [...this.owners].sort((a, b) => a[1].frame - b[1].frame)
    for (const [n, own] of old.slice(0, 32)) if (own.frame < this.frame) this.release(n)
  }

  dispose() {
    this.wakes.dispose()
    this.mesh.dispose()
    this.render.removeMirror(this.mirror)
    if (this.dryFog) this.render.scene.fogNode = this.dryFog
    this.pattern.dispose()
    this.touch.dispose()
  }
}

/** Bright nets that waves cast on whatever lies `depth` meters below them, as a factor on its light. */
function caustics(render: RenderService, depth: N): N {
  const u = render.environment.u
  // Sunlight comes in at an angle, so the nets climb walls and slide with depth.
  const spot = positionWorld.xz.add(u.originTile.xz).add(u.keyDir.xz.div(max(u.keyDir.y, 0.25)).mul(depth))
  const a = noiseAt(spot.add(vec2(u.time.mul(0.31), u.time.mul(0.13))).div(16), float(0)).z
  const b = noiseAt(
    spot
      .add(vec2(u.time.mul(-0.22), u.time.mul(0.27)))
      .div(32)
      .add(0.37),
    float(0),
  ).z
  const net = smoothstep(0.3, 0.62, min(a, b))
  // They need a surface that faces up, some way to focus, and a sun that isn't low.
  const shown = smoothstep(0.1, 0.8, depth)
    .mul(exp(depth.mul(-0.09)))
    .mul(smoothstep(0.05, 0.3, u.keyDir.y))
  return net.mul(2.1).sub(0.32).mul(shown).add(1)
}

/** The grid of tiles, with one more value per tile: where its water is. */
class WaterMesh extends TileMesh {
  private readonly sheets: THREE.InstancedBufferAttribute

  constructor(grid: GridArrays, material: THREE.Material, most: number) {
    super(grid, material, most)
    this.mesh.name = 'water'
    this.sheets = new THREE.InstancedBufferAttribute(new Float32Array(most * 2), 2)
    this.geometry.setAttribute('aWater', this.sheets)
    this.extra.push(this.sheets)
  }

  addWater(n: LandNode, origin: THREE.Vector3, slot: number, level: number) {
    const k = this.count
    this.add(n, origin)
    if (this.count === k) return
    this.sheets.array[k * 2] = slot
    this.sheets.array[k * 2 + 1] = level
  }
}

function data(bytes: Uint8Array<ArrayBuffer>, size: number): THREE.DataTexture {
  const t = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat, THREE.UnsignedByteType)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.colorSpace = THREE.NoColorSpace
  t.needsUpdate = true
  return t
}
