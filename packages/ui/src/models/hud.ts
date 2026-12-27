import type { Element } from '@gf/core'
import { type Signal, signal } from '@preact/signals'

/** A point in the world. Any object with these fields works, and it may move: the HUD reads it every frame. */
export interface WorldPoint {
  x: number
  y: number
  z: number
}

export interface Meter {
  value: number
  max: number
}

export interface ResourceBar extends Meter {
  id: string
  /** String key or plain text. */
  label: string
  /** Which theme color to use. */
  tone: 'mana' | 'stamina' | 'shield' | 'experience' | 'stagger'
  /** Set for a moment when the player tries to spend more than they have. */
  refused?: number
}

export interface AbilitySlot {
  id: string
  /** Input action that triggers it. The HUD shows the matching key or button. */
  action: string
  name: string
  icon: string
  element?: Element
  /** Seconds left, and the full length. */
  cooldown: number
  cooldownMax: number
  charges?: number
  maxCharges?: number
  /** Can't be paid for right now. */
  poor?: boolean
  /** Currently being cast or held. */
  active?: boolean
  empty?: boolean
  /** Drawn larger, for an ultimate or a signature move. */
  major?: boolean
}

export interface StatusEffect {
  id: string
  name: string
  icon: string
  kind: 'buff' | 'debuff'
  /** Seconds left. Leave out for effects with no time limit. */
  left?: number
  duration?: number
  stacks?: number
  /** Buildup before it takes hold, 0..1. */
  buildup?: number
}

export interface ComboState {
  hits: number
  /** Total damage this combo. */
  damage?: number
  /** Style rank, best last: D C B A S SS. */
  rank?: string
  /** Progress to the next rank, 0..1. */
  progress?: number
}

export type ReticleKind = 'none' | 'dot' | 'cross' | 'circle' | 'bow' | 'arc'
export interface ReticleState {
  kind: ReticleKind
  on: 'nothing' | 'enemy' | 'friend' | 'blocked' | 'object'
  /** 0 tight, 1 wide. */
  spread: number
  /** Charge while holding a shot or spell, 0..1. */
  charge: number
}

export interface EnemyPlate {
  id: number | string
  /** Where to draw it, usually just above the head. */
  at: WorldPoint
  name: string
  hp: number
  maxHp: number
  level?: number
  /** Balance left, 0..1. */
  poise?: number
  staggered?: boolean
  statuses?: StatusEffect[]
  kind?: 'normal' | 'elite' | 'ally'
  /** About to attack the player. */
  threat?: boolean
}

export interface BossBar {
  id: number | string
  name: string
  title?: string
  hp: number
  maxHp: number
  /** 1-based. */
  phase: number
  phases: number
  /** Stagger gauge, 0..1. */
  stagger?: number
  staggered?: boolean
  statuses?: StatusEffect[]
}

export interface CompassMarker {
  id: string
  icon: string
  /** Degrees clockwise from north. */
  bearing: number
  meters?: number
  kind?: 'quest' | 'place' | 'waypoint' | 'enemy' | 'ally'
  label?: string
}

export interface ObjectiveView {
  id: string
  quest: string
  steps: { id: string; text: string; done?: boolean; count?: number; total?: number; optional?: boolean }[]
}

export interface PromptView {
  action: string
  /** "Open", "Talk to Ysolde". */
  label: string
  detail?: string
  /** 0..1 while the player holds the button, if it needs holding. */
  hold?: number
  locked?: string
  at?: WorldPoint
}

export interface SubtitleView {
  speaker?: string
  text: string
  /** Where the sound comes from relative to the view, in degrees clockwise. Leave out if it's not in the world. */
  direction?: number
  /** A caption for a sound rather than speech. */
  sound?: boolean
}

export interface MinimapView {
  x: number
  z: number
  /** Degrees clockwise from north. */
  heading: number
  /** Meters from the center to the edge. */
  radius: number
}

export interface DamageNumber {
  at: WorldPoint
  amount: number
  kind: 'normal' | 'critical' | 'weak' | 'resisted' | 'heal' | 'taken' | 'blocked'
  element?: Element
}

export interface HudToast {
  icon?: string
  title: string
  detail?: string
  tone?: 'item' | 'good' | 'bad' | 'quest' | 'level' | 'info'
  /** 0 common to 4 legendary. */
  rarity?: number
  count?: number
  seconds?: number
}

type Listener<T> = (v: T) => void

/** A one-way pipe for things that happen, as opposed to things that are. */
export class Pulse<T> {
  private readonly listeners = new Set<Listener<T>>()
  on(fn: Listener<T>): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  emit(v: T) {
    for (const fn of this.listeners) fn(v)
  }
}

/**
 * Everything on screen during play. Write to a signal when its value changes;
 * the HUD updates only what depends on it. Leave a part null and it disappears.
 */
export interface HudModel {
  /** Turn the whole HUD off, for cutscenes and photos. */
  shown: Signal<boolean>
  /** In a fight. Bars stay up while true and fade out after. */
  combat: Signal<boolean>
  health: Signal<Meter & { shield?: number }>
  resources: Signal<ResourceBar[]>
  level: Signal<{ level: number; progress: number } | null>
  abilities: Signal<AbilitySlot[]>
  /** Index into `abilities` of the one that Cast uses. */
  selected: Signal<number>
  /** The spell wheel is held open. */
  wheel: Signal<boolean>
  statuses: Signal<StatusEffect[]>
  combo: Signal<ComboState | null>
  reticle: Signal<ReticleState>
  lockOn: Signal<{ at: WorldPoint } | null>
  plates: Signal<EnemyPlate[]>
  boss: Signal<BossBar | null>
  /** Degrees clockwise from true north that the camera faces. */
  heading: Signal<number>
  markers: Signal<CompassMarker[]>
  /** Markers drawn in the world itself: quest targets and party members. */
  waypoints: Signal<{ id: string; at: WorldPoint; icon: string; label?: string; kind?: CompassMarker['kind'] }[]>
  objectives: Signal<ObjectiveView[]>
  minimap: Signal<MinimapView | null>
  prompt: Signal<PromptView | null>
  subtitle: Signal<SubtitleView | null>
  /** Things that happen. */
  hit: Pulse<'hit' | 'critical' | 'kill' | 'blocked'>
  hurt: Pulse<{ amount: number; direction?: number }>
  damage: Pulse<DamageNumber>
  area: Pulse<{ name: string; detail?: string }>
  toast: Pulse<HudToast>
}

export const createHudModel = (): HudModel => ({
  shown: signal(true),
  combat: signal(false),
  health: signal({ value: 100, max: 100 }),
  resources: signal([]),
  level: signal(null),
  abilities: signal([]),
  selected: signal(0),
  wheel: signal(false),
  statuses: signal([]),
  combo: signal(null),
  reticle: signal({ kind: 'none', on: 'nothing', spread: 0, charge: 0 }),
  lockOn: signal(null),
  plates: signal([]),
  boss: signal(null),
  heading: signal(0),
  markers: signal([]),
  waypoints: signal([]),
  objectives: signal([]),
  minimap: signal(null),
  prompt: signal(null),
  subtitle: signal(null),
  hit: new Pulse(),
  hurt: new Pulse(),
  damage: new Pulse(),
  area: new Pulse(),
  toast: new Pulse(),
})
