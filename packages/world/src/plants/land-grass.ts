import { clamp, hypot, lerp, smoothstep } from '@gf/core'
import type { RenderService } from '@gf/render'
import { Color } from 'three'
import type { LandService } from '../module.ts'
import { GROUND_KINDS } from '../source.ts'
import { CELLS, VERTS } from '../terrain/grid.ts'
import { type GroundPalette, palettes, type Season } from '../terrain/palette.ts'
import type { LandNode } from '../terrain/quadtree.ts'
import type { GroundKind } from '../types.ts'
import type { Biome } from './biomes.ts'
import type { GrassGround } from './grass.ts'
import { GrassMap } from './grass-ground.ts'
import { clearing } from './placement.ts'

/** Grass on each kind of ground: cover, height, dryness, flowers. */
const GROWTH: Record<GroundKind, [cover: number, tall: number, dry: number, flowers: number]> = {
  grass: [1, 1, 0, 0.6],
  meadow: [1, 1.2, 0.04, 1],
  forest: [0.5, 0.75, 0.06, 0.35],
  needles: [0.2, 0.6, 0.15, 0.15],
  moss: [0.4, 0.5, 0, 0.3],
  dirt: [0.14, 0.6, 0.3, 0.2],
  mud: [0.1, 0.8, 0.1, 0],
  sand: [0.07, 0.9, 0.6, 0],
  pebbles: [0.06, 0.6, 0.3, 0],
  rock: [0, 0.5, 0.3, 0],
  scree: [0.03, 0.5, 0.3, 0.1],
  snow: [0.06, 0.8, 0.7, 0],
  ice: [0, 1, 0, 0],
  marsh: [0.95, 1.5, 0.12, 0.15],
  reed: [0.85, 1.8, 0.3, 0],
  crops: [0.12, 0.6, 0.4, 0],
  road: [0.02, 0.4, 0.3, 0],
  cobble: [0, 0.4, 0.3, 0],
  tundra: [0.65, 0.5, 0.45, 0.6],
  desert: [0.04, 0.6, 1, 0],
  ash: [0, 0.5, 1, 0],
}

export interface LandGrass extends GrassGround {
  /** The ground or its cover changed here: look again. */
  refresh(minX: number, minZ: number, maxX: number, maxZ: number): void
  /** Fill everything around a point now. For loading screens. */
  settle(x: number, z: number, wanted?: (x: number, z: number, size: number) => boolean): void
  dispose(): void
}

export interface LandGrassOptions {
  biome(x: number, z: number): Biome
  /** The same seed the trees use, so that grass thickens in the same clearings. */
  seed: number
  /** Ground colors to blend into. */
  palette: Season | GroundPalette
  /** True where no blade may grow, such as under a house. */
  bare?(x: number, z: number): boolean
}

/** Grass for a `landModule` world: reads what the terrain knows and follows changes to it. */
export function landGrass(render: RenderService, land: LandService, o: LandGrassOptions): LandGrass {
  const { ground } = typeof o.palette === 'string' ? palettes[o.palette] : o.palette
  const colors = GROUND_KINDS.map((k) => new Color(ground[k]))
  const lawn = new Color(ground.meadow).lerp(new Color(ground.grass), 0.5)
  const { store } = land
  let on = true

  const map = new GrassMap(render, {
    height: (x, z) => land.heightAt(x, z),
    look(x, z, out) {
      out.amount = 0
      const n = store.tree.finest(x, z)
      if (!n?.data) return
      const i = clamp(Math.round(((x - n.x) / n.size) * CELLS), 0, CELLS)
      const j = clamp(Math.round(((z - n.z) / n.size) * CELLS), 0, CELLS)
      const k = (j * VERTS + i) * 3
      const kind = n.data.cover[k]
      out.color.copy(colors[kind])
      const [cover, tall, dry, flowers] = GROWTH[GROUND_KINDS[kind]]
      if (cover === 0 || o.bare?.(x, z)) return
      const h = land.heightAt(x, z)
      if (n.data.water && land.waterAt(x, z) !== null) return

      const b = o.biome(x, z)
      const { grass } = b
      const trees = (n.data.cover[k + 1] / 255) * clearing(b, x, z, o.seed)
      const shade = smoothstep(0.2, 0.75, trees)
      const wooded = GROUND_KINDS[kind] === 'forest' || GROUND_KINDS[kind] === 'needles'
      // Where a clearing lets light in, the forest floor turns to lawn.
      const light = wooded ? (1 - shade) * 0.85 : 0
      const slope = hypot(land.heightAt(x + 0.7, z) - h, land.heightAt(x, z + 0.7) - h) / 0.7
      out.amount = lerp(cover, 1, light) * grass.amount * lerp(1, grass.shade ?? 0.3, shade) * (1 - smoothstep(0.75, 1.3, slope))
      out.color.lerp(lawn, light * 0.8)
      out.tall = lerp(tall, 1, light) * grass.tall * lerp(1, 0.75, shade)
      out.dry = 1 - (1 - dry) * (1 - grass.dry) * lerp(1, 1.08, shade)
      out.flowers = lerp(flowers, 0.7, light) * grass.flowers * (1 - shade * 0.7)
    },
  })

  // The land tells the renderer when tiles arrive or change. Listen in.
  const fresh = (n: LandNode) => {
    if (on && n.level < 3) map.refresh(n.x, n.z, n.x + n.size, n.z + n.size)
  }
  const { onReady, onChange } = store
  store.onReady = (n) => {
    onReady(n)
    fresh(n)
  }
  store.onChange = (n) => {
    onChange(n)
    fresh(n)
  }

  return {
    sample: (xz) => map.sample(xz),
    update: (x, z) => map.update(x, z),
    refresh: (...box) => map.refresh(...box),
    settle: (x, z, wanted) => map.settle(x, z, wanted),
    dispose() {
      on = false
      map.dispose()
    },
  }
}
