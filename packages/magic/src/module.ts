import { Combatant } from '@gf/combat'
import { type Entity, type GameModule, Order } from '@gf/core'
import { Magic } from './cast/service.ts'
import type { SpellDef } from './cast/spell.ts'
import type { Climate, GroundInfo, GroundProbe } from './elements/grid.ts'
import { PlayerSpells } from './player.ts'
import { Caster } from './types.ts'

export interface MagicOptions {
  /**
   * The spells in this game: names from the default book, or your own. Only
   * these are prepared, so a spell costs nothing in games that don't list it.
   * Leave it out for the whole default book. `[...spellbook, mine]` adds to it.
   */
  spells?: (string | SpellDef)[]
  /** Start with an empty book. */
  bare?: boolean
  /** Season and weather for fire and ice. A function is asked twice a second. Defaults to reading the sky and wind. */
  climate?: Partial<Climate> | (() => Partial<Climate>)
  /** What the ground is made of. Defaults to asking the land. */
  ground?: GroundProbe
  /** Let the player's buttons cast spells. On by default. */
  control?: boolean
}

/** How well each kind of ground burns when dry. */
const fuelOf: Record<string, number> = {
  crops: 1,
  needles: 0.85,
  reed: 0.8,
  meadow: 0.75,
  forest: 0.7,
  grass: 0.62,
  tundra: 0.4,
  moss: 0.3,
  marsh: 0.15,
  dirt: 0.12,
}

/** The default book is only downloaded by games that use some of it by name. */
async function bookOf({ spells, bare }: MagicOptions): Promise<SpellDef[]> {
  if (bare && !spells) return []
  if (spells?.every((s) => typeof s !== 'string')) return spells
  const { spellbook } = await import('./book/index.ts')
  return (
    spells?.map((s) => {
      const found = typeof s === 'string' ? spellbook.find((d) => d.id === s) : s
      if (!found)
        throw new Error(
          `The default book has no spell named "${s}". Pass your own spell itself, or use one of: ${spellbook.map((d) => d.id).join(', ')}`,
        )
      return found
    }) ?? spellbook
  )
}

/** Spells, the elements on the ground, and everything that makes them work together. */
export function magicModule(o: MagicOptions = {}): GameModule {
  let magic: Magic
  const off: (() => void)[] = []
  return {
    name: 'magic',
    async init(game) {
      magic = new Magic(game)
      const grid = magic.elements
      grid.probe =
        o.ground ??
        ((x, z): GroundInfo => {
          const land = game.maybe('land')
          if (!land) return { height: 0, fuel: 0.62, water: false }
          const s = land.sampleAt(x, z)
          const wet = s.water !== null && s.water > s.height + 0.02
          return { height: s.height, fuel: fuelOf[s.kind] ?? 0, water: wet, waterLevel: s.water ?? undefined }
        })
      magic.define(...(await bookOf(o)))
      game.provide('magic', magic)
      await magic.prepare()

      let sinceClimate = 1
      const climate = () => {
        const env = game.maybe('render')?.environment
        if (env) {
          const wet = env.u.wetness.value as number
          const snow = env.u.snow.value as number
          const len = env.wind.direction.length() || 1
          grid.climate.dryness = Math.max(0.05, 0.72 - wet * 0.6 - snow * 0.35)
          grid.climate.warmth = snow > 0.15 ? -0.8 : 0.25
          grid.climate.windX = (env.wind.direction.x / len) * env.wind.speed
          grid.climate.windZ = (env.wind.direction.y / len) * env.wind.speed
        }
        Object.assign(grid.climate, typeof o.climate === 'function' ? o.climate() : o.climate)
      }
      climate()

      const { fixed, update } = Order
      if (o.control !== false) {
        const hands = new PlayerSpells(magic)
        // After movement has worked out where the player looks, and before attacks begin.
        off.push(game.system('fixed', fixed.intent + 15, 'magic:hands', () => hands._step()))
      }
      off.push(
        // After buttons have asked for swings, and before combat begins them.
        game.system('fixed', fixed.ability - 10, 'magic:swings', (dt) => magic._swings(dt)),
        game.system('fixed', fixed.ability, 'magic:cast', (dt) => magic._abilities(dt)),
        game.system('fixed', fixed.movement + 50, 'magic:moved', () => magic._moved()),
        game.system('fixed', fixed.contact - 10, 'magic:shots', (dt) => magic._shots(dt)),
        game.system('fixed', fixed.contact + 10, 'magic:contact', (dt) => magic._contact(dt)),
        game.system('fixed', fixed.logic, 'magic:elements', (dt) => {
          sinceClimate += dt
          if (sinceClimate > 0.5) {
            sinceClimate = 0
            climate()
          }
          magic._elements(dt)
        }),
        game.system('update', update.vfx - 10, 'magic:view', (dt) => magic._view(dt)),
        game.events.on('combat:hit', (h) => magic._hit(h)),
        game.events.on('combat:stagger', ({ entity }) => magic._staggered(entity)),
        game.events.on('combat:death', ({ entity }) => magic._gone(entity)),
        game.events.on('move', (m) => {
          if (m.kind === 'dash' || m.kind === 'dodge') magic._dodged(m.entity)
        }),
      )
      // Combat may be installed after magic, so look for it once everything is in place.
      let guarded = false
      off.push(
        game.system('fixed', -1000, 'magic:guard', () => {
          if (guarded) return
          guarded = true
          game.maybe('combat')?.modifiers.push((h) => magic._guard(h))
        }),
      )
      const gone = (e: Entity) => magic._gone(e)
      game.world.onRemove(Caster, gone)
      game.world.onRemove(Combatant, gone)
      game.saves.register(magic.memory)
    },
    dispose() {
      for (const f of off) f()
      magic?.clear()
    },
  }
}
