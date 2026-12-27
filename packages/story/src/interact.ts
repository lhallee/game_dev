import { clamp, defineComponent, type Entity, Transform, type World } from '@gf/core'
import { type Condition, describeCondition, testCondition } from './conditions.ts'
import type { Effects } from './effects.ts'
import type { Story } from './story.ts'

/**
 * Ties an entity to someone or something in the story, so its defeat counts for
 * quests, its position is known, and talking to it opens the right dialogue.
 */
export const Actor = defineComponent('Actor', () => ({
  /** The person's id, or the enemy's kind: 'maren', 'wolf'. */
  id: '',
  /** Labels that quests may ask for: 'undead', 'boss'. */
  tags: [] as readonly string[],
  /** The fight it belongs to. */
  encounter: '',
  /** For enemies stronger or weaker than usual, as `story:spawn` asks. `@gf/rpg` gives them the numbers. */
  level: null as number | null,
}))

/** Something the player can use: a door, a chest, a lever, a person. */
export interface InteractableData {
  /** What the prompt says: 'Open', 'Read', 'Talk to Maren'. */
  label: string
  /** Meters. */
  range: number
  /** Seconds to hold the button. 0 means a tap. */
  hold: number
  /** Hidden unless this holds. */
  if: Condition | undefined
  /** Shown but refused unless this holds. */
  needs: Condition | undefined
  because: string
  /** What using it does. */
  do: Effects | undefined
  /** Talk to this person. Set by itself for entities with an `Actor`. */
  talk: string
  /** Works only once. Give it a `key` too, so it stays used after loading a save. */
  once: boolean
  /** A name that never changes, such as 'mill-chest'. */
  key: string
  /** Meters above the entity's position to aim at and show the prompt. */
  height: number
  /** Preferred over others nearby. 0 is normal. */
  priority: number
  enabled: boolean
}
export const Interactable = defineComponent<InteractableData>('Interactable', () => ({
  label: 'Use',
  range: 2.4,
  hold: 0,
  if: undefined,
  needs: undefined,
  because: '',
  do: undefined,
  talk: '',
  once: false,
  key: '',
  height: 1,
  priority: 0,
  enabled: true,
}))

/** What the player could use right now. Shown as a prompt. */
export interface Focus {
  entity: Entity
  label: string
  /** Why it can't be used, or null when it can. */
  blocked: string | null
  /** Progress of a held button, 0 to 1. */
  held: number
  needsHold: boolean
  x: number
  y: number
  z: number
}

/** The direction someone is looking. Doesn't need to be a unit vector. */
export interface Look {
  x: number
  y: number
  z: number
}

/** Finds what the player is looking at within reach, and uses it. */
export class Interaction {
  focus: Focus | null = null
  private readonly story: Story
  private readonly world: World
  private readonly used = new Set<Entity | string>()
  /** After a held button does its work, it has to be let go before it can start again. */
  private spent = false

  constructor(story: Story, world: World) {
    this.story = story
    this.world = world
  }

  /** Choose the best target. Being close matters, but looking straight at something matters more. */
  find(who: Entity, look: Look): Entity | null {
    const { world } = this
    const from = world.get(who, Transform)?.position
    if (!from) return null
    const l = Math.hypot(look.x, look.y, look.z) || 1
    let best: Entity | null = null
    let bestScore = 0
    world.each([Interactable, Transform], (e, it, t) => {
      if (e === who || !it.enabled || this.isSpent(e, it)) return
      const dx = t.position.x - from.x
      const dy = t.position.y + it.height - (from.y + 1.4)
      const dz = t.position.z - from.z
      const flat = Math.hypot(dx, dz)
      // Something at your feet is still in reach, but not something a floor above.
      if (flat > it.range || Math.abs(t.position.y - from.y) > 2.5) return
      const d = Math.hypot(dx, dy, dz) || 1
      const facing = (dx * look.x + dy * look.y + dz * look.z) / (d * l)
      const close = 1 - flat / it.range
      // Within arm's length, direction hardly matters.
      if (facing < 0.25 && flat > 0.9) return
      // The current target gets a small bonus, so the prompt doesn't flicker between two.
      const score = 0.2 + close + clamp(facing, 0, 1) * 1.6 + it.priority + (e === this.focus?.entity ? 0.15 : 0)
      if (score > bestScore && testCondition(it.if, this.story)) {
        bestScore = score
        best = e
      }
    })
    return best
  }

  /** @internal */
  _tick(dt: number, who: Entity, look: Look, pressed: boolean, down: boolean) {
    if (!down) this.spent = false
    if (this.story.busy) {
      this.focus = null
      return
    }
    const e = this.find(who, look)
    if (e === null) {
      this.focus = null
      return
    }
    const it = this.world.need(e, Interactable)
    const p = this.world.need(e, Transform).position
    const name = (kind: string, id: string) => this.story.content.nameOf(kind, id)
    const blocked = testCondition(it.needs, this.story) ? null : it.because || `Requires ${describeCondition(it.needs, name)}`
    const same = this.focus?.entity === e ? this.focus : null
    let held = same?.held ?? 0
    if (it.hold > 0) held = blocked === null && down && !this.spent ? held + dt / it.hold : Math.max(0, held - dt * 3)
    this.focus = {
      entity: e,
      label: it.label,
      blocked,
      held: Math.min(1, held),
      needsHold: it.hold > 0,
      x: p.x,
      y: p.y + it.height,
      z: p.z,
    }
    if (it.hold > 0 ? held >= 1 : pressed) this.use(e, who)
  }

  /** Use something now, whatever the player is looking at. Returns false if it refuses. */
  use(e: Entity, who: Entity): boolean {
    const it = this.world.get(e, Interactable)
    if (!it?.enabled || this.isSpent(e, it) || !testCondition(it.if, this.story)) return false
    if (!testCondition(it.needs, this.story)) {
      this.story.events.emit('story:refused', { entity: e, because: this.focus?.blocked ?? it.because })
      return false
    }
    this.used.add(it.key || e)
    this.spent = true
    this.focus = null
    this.story.events.emit('story:interact', { entity: e, by: who, label: it.label })
    this.story.apply(it.do)
    const person = it.talk || this.world.get(e, Actor)?.id
    if (person && this.story.content.has('person', person) && !this.story.dialogue.talkTo(person))
      this.story.barks.say(person, 'greet', true)
    this.story.settle()
    return true
  }
  private isSpent(e: Entity, it: InteractableData): boolean {
    return it.once && this.used.has(it.key || e)
  }

  reset() {
    this.used.clear()
    this.focus = null
  }
  save() {
    return { used: [...this.used].filter((k) => typeof k === 'string') }
  }
  load(d: ReturnType<Interaction['save']>) {
    this.reset()
    for (const k of d.used) this.used.add(k)
  }
}

declare module '@gf/core' {
  interface GameEvents {
    /** The player used something. */
    'story:interact': { entity: Entity; by: Entity; label: string }
    'story:refused': { entity: Entity; because: string }
  }
}
