/** What a collider is. Queries and collisions choose which of these they care about. */
export const Layer = {
  terrain: 1,
  /** Buildings, rocks, and trees that don't move. */
  static: 2,
  /** Crates, barrels, and anything else pushed around. */
  dynamic: 4,
  character: 8,
  /** Broken pieces. They hit the world but not characters, so rubble never traps the player. */
  debris: 16,
  projectile: 32,
  /** Reports overlaps and blocks nothing. */
  trigger: 64,
  /** Small bits of debris. They hit the world and larger pieces but not each other, which keeps big collapses cheap. */
  crumb: 128,
  /**
   * The bulk of a huge creature. Characters stand on it and bump into it, and cameras stay out of it, but blades and
   * glances pass, or nobody could ever hit or see what's behind its foot.
   */
  giant: 256,
} as const

export type LayerName = keyof typeof Layer

/** Everything a character can stand on or bump into. */
export const Solid = Layer.terrain | Layer.static | Layer.dynamic | Layer.giant
export const AnyLayer = 0xffff

const collidesWith: Record<number, number> = {
  [Layer.terrain]: Layer.dynamic | Layer.debris | Layer.crumb | Layer.character | Layer.projectile,
  [Layer.static]: Layer.dynamic | Layer.debris | Layer.crumb | Layer.character | Layer.projectile,
  [Layer.dynamic]: Solid | Layer.debris | Layer.crumb | Layer.character | Layer.projectile,
  [Layer.character]: Solid,
  [Layer.giant]: Layer.dynamic | Layer.debris | Layer.crumb | Layer.character | Layer.projectile,
  [Layer.debris]: Solid | Layer.debris | Layer.crumb,
  [Layer.crumb]: Solid | Layer.debris,
  [Layer.projectile]: Solid | Layer.character,
  [Layer.trigger]: 0,
}

/** Rapier packs membership into the high 16 bits and the filter into the low 16. */
export const groupsFor = (layer: number) => ((layer << 16) | (collidesWith[layer] ?? AnyLayer)) >>> 0
export const queryGroups = (mask: number) => ((AnyLayer << 16) | mask) >>> 0
