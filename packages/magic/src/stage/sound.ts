import type { Element, Entity, Game } from '@gf/core'
import type { Vector3 } from 'three'

export interface PlayingSound {
  stop(fade?: number): void
  setVolume(v: number, seconds?: number): void
  move(at: Vector3): void
}
/** The parts of the audio service that magic uses. */
export interface Sounds {
  duck(decibels: number, seconds: number, buses?: readonly string[]): void
  play(name: string, o?: { at?: Vector3; follow?: Entity; volume?: number; pitch?: number; fadeIn?: number }): PlayingSound
}

/** Which family of sounds an element uses: `fire/cast`, `fire/release`, `fire/impact-big`. Plain force sounds arcane. */
export const voiceOf = (element: Element) => (element === 'physical' ? 'arcane' : element)

/** The audio service, if the game has one. Magic doesn't depend on that package; one-shot sounds go through the `sound` event. */
export const soundsOf = (game: Game): Sounds | undefined =>
  (game as unknown as { maybe(name: string): unknown }).maybe('audio') as Sounds | undefined
