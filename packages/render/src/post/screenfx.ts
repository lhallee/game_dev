import { type Game, Sequence } from '@gf/core'
import type { Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import type { FramePipeline } from './pipeline.ts'

const v = new THREE.Vector3()

/**
 * One-call screen effects for game feel. All of them run on real time, so they
 * keep moving during hit stop. `intensity` scales everything and belongs in the
 * accessibility settings; `flashes` turns off strobing separately.
 */
export class ScreenFx {
  intensity = 1
  flashes = true
  private readonly game: Game
  private readonly pipe: FramePipeline
  private readonly camera: THREE.PerspectiveCamera

  constructor(game: Game, pipe: FramePipeline, camera: THREE.PerspectiveCamera) {
    this.game = game
    this.pipe = pipe
    this.camera = camera
  }

  /** Fill the screen with a color that fades out. */
  flash(color: THREE.ColorRepresentation = '#ffffff', amount = 0.6, seconds = 0.25) {
    if (!this.flashes) return
    const s = this.pipe.screen
    s.flashColor.value.set(color)
    this.drive('flash', seconds, (t) => (s.flash.value = amount * this.intensity * (1 - t) ** 2))
  }

  /** Anime impact frames: a beat of stark black and white, then its negative. Save it for the biggest hits. */
  impactFrame(seconds = 0.12) {
    if (!this.flashes || this.intensity < 0.25) return
    const s = this.pipe.screen
    this.drive('impact', seconds, (t) => {
      s.impact.value = t < 1 ? 1 : 0
      s.impactInvert.value = t < 0.5 ? 0 : 1
    })
  }

  /** Blur outward from a world position (or the screen center). Sells shockwaves and sudden speed. */
  radialBlur(amount = 0.6, seconds = 0.35, at?: Vector3) {
    const s = this.pipe.screen
    const c = s.radialCenter.value as THREE.Vector2
    c.set(0.5, 0.5)
    if (at) {
      v.copy(at).sub(this.game.origin).project(this.camera)
      if (v.z < 1) c.set(THREE.MathUtils.clamp(v.x * 0.5 + 0.5, 0, 1), THREE.MathUtils.clamp(0.5 - v.y * 0.5, 0, 1))
    }
    this.drive('radial', seconds, (t) => (s.radialBlur.value = amount * this.intensity * (1 - t) ** 2))
  }

  /** Split color at the screen edges. */
  chroma(amount = 1, seconds = 0.3) {
    this.drive('chroma', seconds, (t) => (this.pipe.screen.chroma.value = amount * this.intensity * (1 - t)))
  }

  /** Tint the screen edges, for damage and danger. */
  vignette(color: THREE.ColorRepresentation = '#7a0010', amount = 0.7, seconds = 0.5) {
    const s = this.pipe.screen
    s.vignetteColor.value.set(color)
    this.drive('vignette', seconds, (t) => (s.vignetteExtra.value = amount * this.intensity * (1 - t)))
  }

  /** Fade to a color. Resolves when it gets there. */
  fadeTo(amount: number, seconds = 0.6, color: THREE.ColorRepresentation = '#000000'): Promise<void> {
    const s = this.pipe.screen
    s.fadeColor.value.set(color)
    const from = s.fade.value
    return new Promise((done) => {
      this.game.realTimeline.play(
        new Sequence()
          .during(0, seconds, (t) => (s.fade.value = from + (amount - from) * t), 'sineInOut')
          .finally(() => {
            s.fade.value = amount
            done()
          }),
      )
    })
  }

  letterbox(on: boolean, seconds = 0.5) {
    const s = this.pipe.screen
    const from = s.letterbox.value
    this.drive('letterbox', seconds, (t) => (s.letterbox.value = from + ((on ? 1 : 0) - from) * t))
  }

  /** Held effects. Set each frame while active. */
  set speedLines(x: number) {
    this.pipe.screen.speedLines.value = x * this.intensity
  }
  set desaturate(x: number) {
    this.pipe.screen.desaturate.value = x
  }

  private readonly running = new Map<string, Sequence>()
  private drive(key: string, seconds: number, fn: (t: number) => number | void) {
    // A repeated effect replaces the one still playing instead of fighting it.
    this.running.get(key)?.cancel()
    const seq = new Sequence()
      .during(0, seconds, (t) => void fn(t))
      .finally(() => {
        if (this.running.get(key) === seq) this.running.delete(key)
      })
    this.running.set(key, seq)
    this.game.realTimeline.play(seq)
  }
}
