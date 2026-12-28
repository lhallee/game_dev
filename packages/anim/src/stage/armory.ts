import { DEG, type Game } from '@gf/core'
import { props, type WeaponOptions, weapons } from '@gf/procgen'
import { Euler, Group, type Object3D } from 'three'
import { fitSheath } from '../play/carry.ts'
import type { ToolDef } from '../play/tools.ts'

/** The parts of a moveset that say what is in the hands. */
export interface Arms {
  id: string
  /** Moveset it was retimed from. Clips go by this name. */
  base: string
  weapon: { type: string; style?: string; length: number; grip: string }
}

/** Makes weapons and tools, each kind once, and hands out copies. */
export class Armory {
  private readonly game: Game
  private readonly racks = new Map<string, { weapon: Object3D; sheath: Object3D | null }>()
  private readonly shed = new Map<string, Object3D>()
  constructor(game: Game) {
    this.game = game
  }

  /** One of these for each hand that holds something. */
  take(m: Arms): (Object3D | null)[] {
    const { type, style, length, grip } = m.weapon
    if (grip === 'none') return []
    const one = () => this.make({ type, style, length })
    return (grip === 'dual' ? [one(), one()] : [one()]).filter((o) => o !== null)
  }

  /** By type and style: 'shield/tower'. */
  named(name: string): Object3D | null {
    const [type, style] = name.split('/')
    return this.make({ type, style })
  }

  /** Null without surfaces to make it from, as in tests. */
  make(options: WeaponOptions): Object3D | null {
    const surfaces = this.game.maybe('surfaces')
    if (!surfaces) return null
    const o = { ...options, seed: options.seed ?? `${options.type}/${options.style ?? ''}/${options.length ?? ''}` }
    const key = JSON.stringify(o)
    let made = this.racks.get(key)
    if (!made) {
      const sheath = weapons.sheath(o)
      made = { weapon: surfaces.mesh(weapons.make(o)), sheath: sheath && surfaces.mesh(sheath) }
      this.racks.set(key, made)
    }
    return fitSheath(made.weapon.clone(), made.sheath?.clone() ?? null)
  }

  /** A tool with the point where it's held at the origin. `pick` chooses among several. Null without surfaces to make it from. */
  tool(d: ToolDef, pick = 0): Object3D | null {
    const things = typeof d.thing === 'string' ? [d.thing] : d.thing
    const thing = things[pick % things.length]
    const [type, style] = thing.split('/')
    const model = style === undefined ? this.prop(thing, d.variant) : this.make({ type, style, length: d.length })
    if (!model) return null
    const [x, y, z] = d.turn ?? [0, 0, 0]
    model.setRotationFromEuler(new Euler(x * DEG, y * DEG, z * DEG))
    model.scale.setScalar(d.scale ?? 1)
    const [gx, gy, gz] = d.grip ?? [0, 0, 0]
    model.position.set(-gx, -gy, -gz)
    const held = new Group()
    held.name = thing
    held.add(model)
    return held
  }
  private prop(name: string, variant?: string): Object3D | null {
    const surfaces = this.game.maybe('surfaces')
    if (!surfaces) return null
    const key = `${name}/${variant ?? ''}`
    let made = this.shed.get(key)
    if (!made) {
      made = surfaces.mesh(props.make(name, { variant, seed: 1 }))
      this.shed.set(key, made)
    }
    return made.clone()
  }
}
