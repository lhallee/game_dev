import type { Game } from '@gf/core'
import { type WeaponOptions, weapons } from '@gf/procgen'
import type { Object3D } from 'three'

/** The parts of a moveset that say what is in the hands. */
export interface Arms {
  id: string
  /** Moveset it was retimed from. Clips go by this name. */
  base: string
  weapon: { type: string; style?: string; length: number; grip: string }
}

/** Makes weapons for fighters that nobody has armed. */
export class Armory {
  private readonly game: Game
  private readonly racks = new Map<string, Object3D>()
  constructor(game: Game) {
    this.game = game
  }

  /** One of these for each hand that holds something. */
  take(m: Arms): (Object3D | null)[] {
    const { type, style, length, grip } = m.weapon
    if (grip === 'none' || !this.game.maybe('surfaces')) return []
    const one = () => this.make({ type, style, length }).clone()
    return grip === 'dual' ? [one(), one()] : [one()]
  }

  /** By type and style: 'shield/tower'. */
  named(name: string): Object3D | null {
    if (!this.game.maybe('surfaces')) return null
    const [type, style] = name.split('/')
    return this.make({ type, style }).clone()
  }

  make(o: WeaponOptions): Object3D {
    const key = `${o.type}/${o.style ?? ''}/${o.length ?? ''}`
    let made = this.racks.get(key)
    if (!made) {
      made = this.game.service('surfaces').mesh(weapons.make({ seed: key, ...o }))
      this.racks.set(key, made)
    }
    return made
  }
}
