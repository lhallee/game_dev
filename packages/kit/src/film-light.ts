import { clamp, type Entity, type Game, tune } from '@gf/core'
import { Layer } from '@gf/physics'
import type { Effect } from '@gf/vfx'
import { Vector3 } from 'three'
import type { Setup } from './framing.ts'
import { standing } from './who.ts'

export const filmLightTuning = tune('kit.filmLight', {
  /** How brightly the main light falls on a face when it's dark, where 1 is sunlight. 0 leaves scenes to the world's own light. */
  key: 0.42,
  /** The light from behind that lifts hair and shoulders off a dark background. */
  rim: 0.5,
  /** How much of the main light a face gets by day when it's in the shade. */
  shade: 0.5,
})

/** Meters the lamps reach. Faces are lit from nearer than a third of it. */
const REACH = 5

/**
 * Lights faces the way a film crew does: a warm main light from the side they
 * look toward, and a cool one from behind. It only comes up as the picture
 * gets dark, because by day the sun does that job. Conversations at night and
 * in winter would otherwise show two gray shapes.
 */
export class FilmLight {
  private readonly game: Game
  private key: Effect | null = null
  private rim: Effect | null = null

  constructor(game: Game) {
    this.game = game
    const palettes = game.maybe('vfx')?.palettes
    palettes?.define('film-key', { core: '#ffffff', hot: '#fff3e2', main: '#ffe2c0', deep: '#c98f5a', edge: '#2a1a0e' })
    palettes?.define('film-rim', { core: '#ffffff', hot: '#dfeaff', main: '#b4ccff', deep: '#5d78c4', edge: '#0f1836' })
  }

  /** Light whoever this picture is about. Call it on every cut. */
  shine(subject: Entity, other: Entity | null, { from }: Setup) {
    const face = this.faceOf(subject)
    if (!face) return
    const need = this.need(face.at)
    if (need <= 0.02) return this.off(0.3)
    const toCamera = new Vector3(from.x - face.at.x, 0, from.z - face.at.z)
    if (toCamera.lengthSq() < 1e-4) toCamera.copy(face.looks)
    toCamera.normalize()
    const across = new Vector3(-toCamera.z, 0, toCamera.x)
    // From the side they look toward, so the cheek near the camera falls into soft shadow.
    if (across.dot(face.looks) < 0) across.negate()
    const key = new Vector3().addScaledVector(toCamera, 1).addScaledVector(across, 1.05).setY(0.7)
    const rim = new Vector3().addScaledVector(toCamera, -0.95).addScaledVector(across, -0.75).setY(0.85)
    // Two people in one picture share their lamps, which then hang between them.
    const second = other === null ? null : this.faceOf(other)
    if (second) {
      const apart = new Vector3().subVectors(second.at, face.at)
      if (Math.abs(apart.dot(toCamera)) < apart.length() * 0.6) {
        key.copy(toCamera).multiplyScalar(1.5).setY(0.9).addScaledVector(apart, 0.5)
        rim.copy(toCamera).multiplyScalar(-1.4).setY(1.1).addScaledVector(apart, 0.5)
      }
    }
    this.key = this.lamp(this.key, 'film-key', subject, face, key, filmLightTuning.key * need)
    this.rim = this.lamp(this.rim, 'film-rim', subject, face, rim, filmLightTuning.rim * need)
  }

  /** Fade the lamps out. */
  off(seconds = 0.6) {
    this.key?.stop(seconds)
    this.rim?.stop(seconds)
    this.key = this.rim = null
  }

  /** Hang a lamp this far from someone's face. It goes where they go. */
  private lamp(was: Effect | null, palette: string, who: Entity, face: Face, offset: Vector3, bright: number): Effect | null {
    const vfx = this.game.maybe('vfx')
    if (!vfx) return null
    const lamp =
      was?.alive && !was.stopping
        ? was
        : vfx
            .spawn({ at: face.at, seconds: Number.POSITIVE_INFINITY, palette, quiet: true })
            .light({ bright: 1, reach: REACH, priority: 2, flicker: 0 })
    // Lamps are measured a third of the way out, so nearer ones have to be turned down.
    lamp.strength = bright * (offset.length() / (REACH * 0.33)) ** 2
    return lamp.attach(who, [offset.x, offset.y + face.height, offset.z])
  }

  /** 0 when daylight is enough, up to 1 in the dark. */
  private need(at: Vector3): number {
    const env = this.game.maybe('render')?.environment
    if (!env) return 0
    const dark = clamp(1.15 - env.brightness * 1.4, 0, 1)
    if (dark >= filmLightTuning.shade) return dark
    // Trunks are solid and crowns aren't, so the shade of a forest has to be asked for.
    const inShade =
      (this.game.maybe('render')?.canopy.under(at.x, at.y, at.z) ?? 0) > 0.4 ||
      this.game.maybe('physics')?.raycast(at, env.keyDirection, 80, { layers: Layer.terrain | Layer.static })
    return inShade ? filmLightTuning.shade : dark
  }

  private faceOf(e: Entity): Face | null {
    const s = standing(this.game, e)
    if (!s) return null
    const height = s.height * 0.91
    return { at: s.at.clone().setY(s.at.y + height), height, looks: new Vector3(0, 0, -1).applyQuaternion(s.turn).setY(0) }
  }
}

interface Face {
  at: Vector3
  /** Meters above the ground they stand on. */
  height: number
  looks: Vector3
}
