import { clamp, damp, type Entity, type Game, Player, Transform } from '@gf/core'
import type { MusicPlayer } from './player.ts'
import type { Mood } from './score.ts'

/** What the director has noticed, all 0..1 except the counts. */
export interface Tension {
  /** Enemies that have seen the player. */
  hunters: number
  /** Enemies that suspect something. */
  watchers: number
  /** Blows traded lately. */
  heat: number
  /** Health of the player. */
  health: number
  boss: boolean
}

export interface DirectorOptions {
  /** Mood when nothing is happening. Stories and places change it. */
  base?: Mood
  /** Change mood by itself when fights begin and end. */
  combat?: boolean
  /** Play short figures when quests, levels, and discoveries happen. */
  stingers?: boolean
}

/** Seconds without danger before the music lets go. */
const CALM_AFTER = 7

/**
 * Follows the game and tells the music what is happening: it listens to who
 * has noticed the player, how hard the fighting is, and what the story and
 * bosses ask for. Turn it off with `enabled` to run the music yourself.
 */
export class MusicDirector {
  enabled = true
  base: Mood
  /** Intensity of the base mood. */
  calm = 0.35
  readonly state: Tension = { hunters: 0, watchers: 0, heat: 0, health: 1, boss: false }

  private readonly music: MusicPlayer
  private readonly game: Game
  private readonly options: Required<DirectorOptions>
  private readonly alert = new Map<Entity, 'suspicious' | 'alert' | 'searching'>()
  private readonly off: () => void
  private quiet = 99
  private since = 0
  private bossMood: Mood | null = null

  constructor(game: Game, music: MusicPlayer, o: DirectorOptions = {}) {
    this.game = game
    this.music = music
    this.options = { base: 'explore', combat: true, stingers: true, ...o }
    this.base = this.options.base
    this.off = game.events.tap((name, payload) => this.hear(name, (payload ?? {}) as Record<string, any>))
  }

  /** How strongly the moment calls for each kind of music. Exposed for tests and tools. */
  judge(): { mood: Mood; intensity: number } {
    const s = this.state
    if (s.boss) return { mood: this.bossMood ?? 'boss1', intensity: clamp(0.6 + 0.3 * s.heat + 0.3 * (1 - s.health), 0, 1) }
    if (s.hunters > 0 || s.heat > 0.25)
      return { mood: 'combat', intensity: clamp(0.3 + 0.12 * s.hunters + 0.4 * s.heat + 0.2 * (1 - s.health), 0, 1) }
    if (s.watchers > 0) return { mood: 'tension', intensity: clamp(0.35 + 0.15 * s.watchers, 0, 0.9) }
    return { mood: this.base, intensity: this.calm }
  }

  update(dt: number) {
    this.state.heat = damp(this.state.heat, 0, 0.16, dt)
    this.since += dt
    if (this.since < 0.4) return
    const step = this.since
    this.since = 0
    this.look()
    if (!this.enabled || !this.options.combat || !this.music.playing) return
    const want = this.judge()
    const danger = want.mood !== this.base
    this.quiet = danger ? 0 : this.quiet + step
    // A lull in a fight isn't the end of it.
    if (!danger && this.quiet < CALM_AFTER) {
      this.music.intensity = Math.min(this.music.intensity, 0.35)
      return
    }
    this.music.setMood(want.mood)
    this.music.intensity = want.intensity
  }

  dispose() {
    this.off()
  }

  private look() {
    const { world } = this.game
    let hunters = 0
    let watchers = 0
    const player = world.first(Player)
    const here = player === undefined ? undefined : world.get(player, Transform)?.position
    for (const [e, mood] of this.alert) {
      const at = world.exists(e) ? world.get(e, Transform)?.position : undefined
      const dead = world.exists(e) && (world.inspect(e).Combatant as { dead?: boolean } | undefined)?.dead
      if (!at || dead) {
        this.alert.delete(e)
        continue
      }
      if (here && at.distanceTo(here) > 90) continue
      if (mood === 'alert') hunters++
      else watchers++
    }
    this.state.hunters = hunters
    this.state.watchers = watchers
    const body = player === undefined ? undefined : (world.inspect(player).Combatant as { hp: number; maxHp: number } | undefined)
    this.state.health = body ? clamp(body.hp / Math.max(1, body.maxHp), 0, 1) : 1
  }

  private isPlayer(e: Entity | null | undefined) {
    return e !== null && e !== undefined && this.game.world.exists(e) && this.game.world.has(e, Player)
  }

  private hear(name: string, e: Record<string, any>) {
    if (!this.enabled) return
    const sting = (s: string) => {
      if (this.options.stingers && this.music.playing) this.music.sting(s)
    }
    switch (name) {
      case 'ai:mood':
        if (e.mood === 'calm') this.alert.delete(e.entity)
        else {
          // Being noticed for the first time is worth a jolt.
          if (e.mood === 'alert' && this.isPlayer(e.target) && this.state.hunters === 0 && this.quiet > CALM_AFTER && !this.state.boss)
            sting('danger')
          this.alert.set(e.entity, e.mood)
        }
        break
      case 'combat:hit':
        if (this.isPlayer(e.target) || this.isPlayer(e.attacker)) this.state.heat = Math.min(1, this.state.heat + 0.09)
        break
      case 'combat:death':
        this.alert.delete(e.entity)
        if (this.isPlayer(e.entity)) {
          sting('death')
          this.alert.clear()
          this.state.boss = false
        }
        break
      case 'boss:moment':
        this.boss(e as { moment: string; music: string | null }, sting)
        break
      case 'story:mood':
      case 'story:cue': {
        const cue = name === 'story:mood' ? e.music : e.cue?.type === 'music' ? e.cue.music : null
        if (!cue) break
        this.music.cue(cue)
        if (this.music.mood) this.base = this.music.mood
        this.calm = this.music.intensity
        break
      }
      case 'story:quest':
        if (e.change === 'started') sting('quest')
        if (e.change === 'done') sting('quest-done')
        break
      case 'story:place':
        if (e.change === 'found') sting('found')
        break
      case 'story:codex':
        sting('secret')
        break
      case 'story:rest':
        sting('rest')
        break
      case 'rpg:level':
        sting('level')
        break
    }
  }

  private boss(e: { moment: string; music: string | null }, sting: (s: string) => void) {
    if (e.music) {
      this.music.cue(e.music)
      this.bossMood = this.music.mood
    }
    if (e.moment === 'start') {
      this.state.boss = true
      this.bossMood ??= 'boss1'
      if (!e.music) sting('boss')
    }
    if (e.moment === 'desperation' || e.moment === 'enrage') this.bossMood = 'boss3'
    if (e.moment === 'won' || e.moment === 'lost' || e.moment === 'reset') {
      this.state.boss = false
      this.bossMood = null
      this.quiet = 0
      if (e.moment === 'won') sting('victory')
    }
  }
}
