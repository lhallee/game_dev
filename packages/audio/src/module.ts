import { clamp, type Game, type GameModule, Order, Player, smoothstep } from '@gf/core'
import type { Vector3 } from 'three'
import { Ambience } from './ambience/ambience.ts'
import type { Surroundings } from './ambience/surroundings.ts'
import type { VolumeSettings } from './engine/mixer.ts'
import { AudioEngine, type AudioOptions, type SoundHandle } from './engine/service.ts'
import { type MapOptions, SoundMap } from './map.ts'
import { type DirectorOptions, MusicDirector } from './music/director.ts'
import { type MusicOptions, MusicPlayer } from './music/player.ts'
// Registers the scores that come with the package, so they can be asked for by name.
import './music/scores/index.ts'
import { Speaker } from './voice/speaker.ts'

export interface AudioModuleOptions extends AudioOptions, MapOptions {
  /** Score to begin with, and how. Leave it out for silence until something calls `music.play`. */
  music?: string | ({ score: string } & MusicOptions)
  /** How the music follows the game. False leaves it to you. */
  director?: DirectorOptions | false
  /** Facts about the surroundings that never change, or a function that reports them. False turns the ambience off. */
  ambience?: Partial<Surroundings> | ((listener: Vector3) => Partial<Surroundings>) | false
  /** Play sounds for the game's events by the rules in `soundMap`. On by default. */
  map?: boolean
  /** Speak dialogue in invented syllables when there is no recording. On by default. */
  babble?: boolean
  /** A heartbeat when the player is badly hurt, and wind when moving very fast. On by default. */
  body?: boolean
}

/** Everything about sound, as one service. */
export class GameAudio extends AudioEngine {
  readonly music: MusicPlayer
  readonly ambience: Ambience
  readonly voices: Speaker
  readonly map: SoundMap
  readonly director: MusicDirector
  private readonly vitals: Vitals | null
  private readonly unsubscribe: (() => void)[] = []

  constructor(game: Game, o: AudioModuleOptions = {}) {
    super(game, o)
    this.music = new MusicPlayer(this)
    this.ambience = new Ambience(this, game)
    this.voices = new Speaker(this)
    this.map = new SoundMap(game, this, o)
    this.director = new MusicDirector(game, this.music, o.director || {})
    this.director.enabled = o.director !== false
    this.map.enabled = o.map ?? true
    this.voices.babble = o.babble ?? true
    this.vitals = (o.body ?? true) ? new Vitals(this) : null
    if (o.ambience === false) this.ambience.enabled = false
    else if (typeof o.ambience === 'function') this.ambience.source = o.ambience
    else if (o.ambience) this.ambience.set(o.ambience)
    if (o.music) {
      const { score, ...rest } = typeof o.music === 'string' ? { score: o.music } : o.music
      this.music.play(score, rest)
    }
    // The typewriter's tick and a speaking voice would fight.
    this.accept = (name) => !(this.voices.active && /^ui[-/]type$/.test(name))
    this.unsubscribe.push(game.events.tap((name, payload) => this.listen(name, (payload ?? {}) as Record<string, any>)))
  }

  override update(dt: number) {
    this.map.update()
    this.vitals?.update(dt)
    super.update(dt)
    this.director.update(dt)
    this.music.update(dt)
    this.ambience.update(dt)
    this.voices.update(dt)
  }

  override dispose() {
    for (const f of this.unsubscribe) f()
    this.director.dispose()
    this.map.dispose()
    this.music.dispose()
    this.ambience.dispose()
    super.dispose()
  }

  private listen(name: string, e: Record<string, any>) {
    if (name === 'settings:change' && typeof e.id === 'string' && e.id.startsWith('audio.')) {
      const key = e.id.slice(6)
      if (key in this.volumes) this.volumes[key as keyof VolumeSettings] = Number(e.value)
      else if (key === 'mono') this.whenUnlocked(() => this.mixer && (this.mixer.mono = Boolean(e.value)))
      else if (key === 'quietNights') this.whenUnlocked(() => this.mixer && (this.mixer.gentle = Boolean(e.value)))
      else if (key === 'muteInBackground') this.muteInBackground = Boolean(e.value)
    }
    // Lines from conversations, scenes, and people passing by.
    if (name === 'story:line' && e.line?.text && e.how !== 'choice')
      this.voices.say(e.line.text, {
        who: e.line.who,
        voice: e.line.voiceName,
        mood: e.line.mood,
        clip: e.line.voice,
        aside: e.how === 'bark',
      })
    if (name === 'story:dialogue' && !e.view) this.voices.hush()
    if (name === 'magic:sky' && e.dark > 0.2) {
      this.ambience.set({ dread: clamp(e.dark, 0, 1) })
      setTimeout(() => this.ambience.set({ dread: null }), clamp(e.seconds ?? 5, 1, 60) * 1000)
    }
  }
}

/** Sounds of the player's own body: wind in the ears at speed, and a heartbeat near death. */
class Vitals {
  private readonly audio: AudioEngine
  private wind: SoundHandle | null = null
  private beat = 0
  constructor(audio: AudioEngine) {
    this.audio = audio
  }
  update(dt: number) {
    const { game, mixer } = this.audio
    if (!mixer || game.time.paused) return
    const e = game.world.first(Player)
    if (e === undefined) {
      this.wind?.stop(0.3)
      this.wind = null
      return
    }
    const parts = game.world.inspect(e) as {
      Motor?: { velocity: Vector3; mode: string }
      Combatant?: { hp: number; maxHp: number; dead: boolean }
    }
    const speed = parts.Motor?.velocity.length() ?? 0
    const rush = parts.Motor?.mode === 'glide' ? 0 : smoothstep(11, 32, speed)
    if (rush > 0.02 && !this.wind) this.wind = this.audio.play('move/glide', { volume: 0, fadeIn: 0.2 })
    this.wind?.setVolume(rush * 0.8)
    this.wind?.setPitch(0.75 + speed / 60)
    if (rush <= 0 && this.wind) {
      this.wind.stop(0.4)
      this.wind = null
    }
    const c = parts.Combatant
    const health = c && !c.dead ? c.hp / Math.max(1, c.maxHp) : 1
    this.beat -= dt
    if (health < 0.27 && this.beat <= 0) {
      this.audio.play('heart/beat', { volume: 0.6 + 1.6 * (0.27 - health) })
      this.beat = 0.62 + health * 1.6
    }
  }
}

declare module '@gf/core' {
  interface ServiceMap {
    audio: GameAudio
  }
}

/**
 * Sound and music.
 *
 *   createGame({ modules: [audioModule({ music: 'long-road', ambience: { forest: 0.6 } })] })
 *   game.service('audio').play('fire/impact', { at })
 *
 * Works with no audio files. Add recordings with `audio.bank.useFiles(name, urls)`,
 * music with `stems` in a score, and spoken lines with `audio.voices.recording`.
 */
export function audioModule(o: AudioModuleOptions = {}): GameModule {
  let audio: GameAudio | null = null
  return {
    name: 'audio',
    init(game) {
      audio = new GameAudio(game, o)
      game.provide('audio', audio)
      // Real time: menus, pausing, and slow motion all need sound to keep going.
      game.system('update', Order.update.audio, 'audio', (_dt, g) => audio?.update(g.time.realDt))
    },
    dispose() {
      audio?.dispose()
      audio = null
    },
  }
}
