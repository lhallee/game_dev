import type { ColorRepresentation, Object3D } from 'three'
import { Quaternion, type Vector3 } from 'three'
import { type DistortOptions, distort } from './distortion.ts'
import type { DissolveOptions, GhostOptions } from './ghosts.ts'
import { type LightOptions, light } from './lights.ts'
import { type MoodOptions, mood } from './mood.ts'
import { type EffectOptions, Playback, type Spot } from './playback.ts'
import type { VfxService } from './service.ts'
import { type AnyKind, Shape, type ShapeOptions } from './shape.ts'
import * as S from './shapes/index.ts'
import { type ForceOptions, force, type SolidOptions, solid } from './swarm.ts'
import { scaled, type Track } from './track.ts'

const wq = new Quaternion()

export interface FullBeamOptions extends Omit<S.BeamOptions, 'layer' | 'length'> {
  length?: Track
  /** Flares where it starts and ends. On by default. */
  flares?: boolean
}
export interface RuneStackOptions extends S.RuneOptions {
  /** How many circles, one above the other along the effect's up axis. */
  count: number
  /** Meters between them. */
  gap: number
  /** Size of each as a share of the one before. */
  shrink?: number
  /** Seconds between one starting to draw and the next. */
  every?: number
}

/**
 * A group of shapes, particles, lights, and sounds that play as one thing.
 *
 * Build one with `vfx.spawn(...)` and call its methods, or play a named one
 * with `vfx.play('explosion', ...)`. Everything is placed relative to the
 * effect and grows with its scale. It cleans up after itself.
 *
 *   vfx.spawn({ at, palette: 'frost', seconds: 1.5, scale: 3 })
 *     .rune({ design: 'snow', radius: 2, ground: true })
 *     .at(0.4, (fx) => fx.crystals({ radius: 1.6, height: 2.4 }).burst(shards, 40).shake(0.4))
 */
export class Effect extends Playback {
  /** Add any kind of shape, and get it back to steer or end on its own. The methods below are shorthand for this. */
  add<O extends ShapeOptions>(kind: AnyKind<O>, o: O): Shape<O> {
    // A grounded circle is drawn by projection, which is a different kind of shape.
    const actual = (kind as unknown) === S.rune && (o as { ground?: boolean }).ground ? (S.groundRune as unknown as AnyKind<O>) : kind
    const s = new Shape<O>(this, actual, o)
    if (o.stay) {
      const p = this.frame(o.at).position
      this.shapeTurn(o, wq)
      s.home = { x: p.x, y: p.y, z: p.z, q: [wq.x, wq.y, wq.z, wq.w] }
    }
    this.shapes.push(s)
    return s
  }
  private also<O extends ShapeOptions>(kind: AnyKind<O>, o: O): this {
    this.add(kind, o)
    return this
  }

  // --- light and force ---

  /** A flash or glow that always faces the camera. */
  flare(o: S.FlareOptions): this {
    return this.also(S.flare, o)
  }
  /** A shockwave or a crisp line racing outward. */
  ring(o: S.RingOptions): this {
    return this.also(S.ring, o)
  }
  /** A bubble of force. */
  dome(o: S.DomeOptions): this {
    return this.also(S.dome, o)
  }
  /** The arc of a blade. */
  slash(o: S.SlashOptions): this {
    return this.also(S.slash, o)
  }
  /** A ray or pillar of light: a solid core, torn streaks around it, and a soft halo. */
  beam(o: FullBeamOptions): this {
    const { flares = true, ...rest } = o
    const length = o.length ?? (o.along === 'target' ? 1 : 10)
    this.add(S.beam, { ...rest, length, layer: 'halo', radius: scaled(o.radius, 2.1), cover: 0 })
    this.add(S.beam, { ...rest, length, layer: 'sheath', radius: o.radius })
    this.add(S.beam, { ...rest, length, layer: 'core', radius: scaled(o.radius, 0.42), cover: 0.9 })
    if (flares) {
      const { life, enter, exit, delay, palette, at, erode } = o
      const common = { life, enter, exit, delay, palette, erode }
      this.add(S.flare, { ...common, at, size: scaled(o.radius, 7), glow: 0.8 })
      if (o.along === 'target') {
        this.add(S.flare, { ...common, at: 'target', size: scaled(o.radius, 9), glow: 0.9 })
        this.add(S.flare, { ...common, at: 'target', style: 'burst', size: scaled(o.radius, 8), spin: 1.7 })
      }
    }
    return this
  }
  /** Lightning. */
  bolt(o: S.BoltOptions): this {
    if (this.round < 0 || !this.vfx.steady) return this.also(S.bolt, o)
    // Arcs that `every` keeps adding blink. For players who asked for fewer flashes, few of them fade slowly instead.
    const { arcs } = this
    if (arcs.round !== this.round) {
      if (this.age < arcs.next) return this
      arcs.round = this.round
      arcs.next = this.age + S.CALM
    }
    return this.also(S.bolt, { ...o, life: Math.max(o.life ?? 0, S.CALM * 1.3) })
  }
  private readonly arcs = { round: -1, next: Number.NEGATIVE_INFINITY }
  /** A ribbon behind the moving effect, or behind a blade if you pass `edges`. */
  trail(o: S.TrailOptions): this {
    return this.also(S.trail, o)
  }
  /** Brightens what's around it. */
  light(o: LightOptions): this {
    return this.also(light, o)
  }

  /** Pull, swirl, or blow the `swarm` particles nearby, whoever launched them. */
  force(o: ForceOptions): this {
    return this.also(force, o)
  }
  /** A ball that `swarm` particles can't pass through. */
  solid(o: SolidOptions): this {
    return this.also(solid, o)
  }

  // --- magic ---

  /** A circle of signs, drawn stroke by stroke. */
  rune(o: S.RuneOptions): this {
    return this.also(S.rune, o)
  }
  /** Circles stacked along the effect's up axis, each turning against the one below. */
  runes(o: RuneStackOptions): this {
    const { count, gap, shrink = 0.86, every = 0.12, ...rest } = o
    const [x, y, z] = o.at && o.at !== 'target' ? o.at : [0, 0.1, 0]
    for (let i = 0; i < count; i++)
      this.add(S.rune, {
        ...rest,
        radius: scaled(o.radius, shrink ** i),
        at: [x, y + gap * i, z],
        delay: (o.delay ?? 0) + every * i,
        spin: (o.spin ?? 1) * (i % 2 ? -1.3 : 1),
      })
    return this
  }
  /** A ward of six-sided panes. `strike` makes it ripple. */
  barrier(o: S.BarrierOptions): this {
    return this.also(S.barrier, o)
  }
  /** Ripple this effect's barriers from where they were struck. */
  strike(point: Vector3, power = 1): this {
    for (const s of this.shapes) if ((s.kind as unknown) === S.barrier) S.strikeBarrier(s, point, power)
    return this
  }
  portal(o: S.PortalOptions): this {
    return this.also(S.portal, o)
  }
  blackHole(o: S.BlackHoleOptions): this {
    this.add(S.blackHole, o)
    return this.also(S.blackHoleDepth, o)
  }
  /** Swords of light. */
  blades(o: S.BladeOptions): this {
    return this.also(S.blades, o)
  }

  // --- matter ---

  /** Solid, lobed fire and smoke. */
  billow(o: S.BillowOptions): this {
    return this.also(S.billow, o)
  }
  /** A ring of dust rolling outward along the ground. */
  surge(o: S.SurgeOptions): this {
    return this.also(S.surge, o)
  }
  flames(o: S.FlameOptions): this {
    return this.also(S.flames, o)
  }
  /** A tornado or whirling column. */
  funnel(o: S.FunnelOptions): this {
    return this.also(S.funnel, o)
  }
  /** A crown of thrown-up water. */
  splash(o: S.SplashOptions): this {
    return this.also(S.splash, o)
  }
  /** A breaking wave. Move the effect to drive it. */
  wave(o: S.WaveOptions): this {
    return this.also(S.wave, o)
  }
  crystals(o: S.CrystalOptions): this {
    return this.also(S.crystals, o)
  }
  /** Roots, vines, jets of water, and grasping shadow. */
  tendrils(o: S.TendrilOptions): this {
    return this.also(S.tendrils, o)
  }
  flowers(o: S.FlowerOptions): this {
    return this.also(S.flowers, o)
  }
  /** A mark laid over whatever is there. */
  decal(o: S.DecalOptions): this {
    return this.also(S.decal, o)
  }

  // --- meshes ---

  /** Leave a glowing copy of something in its current pose. For dodges, blinks, and fast attacks. */
  ghost(source: Object3D, o: GhostOptions = {}): this {
    this.vfx.gpu?.ghosts.leave(source, { palette: this.palette, seed: this.rng.float(), ...o }, this.vfx.game.origin)
    return this
  }
  /** Burn something away, or bring it into being, with a glowing edge. */
  dissolve(source: Object3D, o: DissolveOptions = {}): this {
    this.vfx.gpu?.dissolver.run(source, { palette: this.palette, seed: this.rng.float(), ...o })
    return this
  }

  // --- surroundings ---

  /** Bend the image behind it: hot air, a shock front, or a lens. */
  distort(o: DistortOptions): this {
    return this.also(distort, o)
  }
  /** Change the light of the whole world for a while. */
  mood(o: MoodOptions): this {
    return this.also(mood, o)
  }
  /** Ask for a sound at the effect. */
  sound(name: string, o: { volume?: number; pitch?: number } = {}): this {
    if (!this.quiet) this.vfx.game.events.emit('sound', { name, at: this.position.clone(), ...o })
    return this
  }
  /** Shake the camera, fading with distance. */
  shake(strength: number, seconds?: number): this {
    if (!this.quiet) this.vfx.game.events.emit('camera:shake', { strength, seconds, at: this.position.clone() })
    return this
  }
  /** Leave a mark on the living ground: grass bends, snow melts, and soil chars. */
  ground(radius: number, change: Parameters<VfxService['paint']>[2], at?: Spot): this {
    this.vfx.paint(this.frame(at).position, radius * this.scale, change)
    return this
  }

  // --- the screen ---

  /** Light up the whole screen for a moment. Fades with distance. */
  flash(amount = 0.4, seconds = 0.2, color?: ColorRepresentation): this {
    const near = this.nearness()
    if (near > 0.02) this.vfx.screen?.flash(color ?? this.vfx.palettes.get(this.palette).hot, amount * near, seconds)
    return this
  }
  /** Stark black and white for a beat. Save it for the biggest hits. */
  impactFrame(seconds = 0.1): this {
    if (this.nearness() > 0.3) this.vfx.screen?.impactFrame(seconds)
    return this
  }
  /** Blur the screen outward from the effect. */
  radialBlur(amount = 0.5, seconds = 0.35): this {
    const near = this.nearness()
    if (near > 0.02) this.vfx.screen?.radialBlur(amount * near, seconds, this.position)
    return this
  }
  /** Split colors at the screen's edges. */
  chroma(amount = 0.8, seconds = 0.3): this {
    const near = this.nearness()
    if (near > 0.02) this.vfx.screen?.chroma(amount * near, seconds)
    return this
  }
  /** 1 at the camera, fading to 0 by about sixty effect-sizes away. Always 0 for quiet effects. */
  private nearness(): number {
    const eye = this.vfx.eye
    if (this.quiet || !eye) return 0
    return Math.max(0, 1 - eye.distanceTo(this.position) / (60 * Math.max(0.5, this.scale))) ** 0.7
  }
}

/** A named, reusable effect. */
export interface EffectDef {
  id: string
  frame?: EffectOptions['frame']
  /** One line for browsing: what it looks like and when to use it. */
  about: string
  palette?: string
  /** How long it lasts at scale 1. Infinity runs until stopped. */
  seconds: number
  /** Meters it covers from its middle at scale 1, for framing previews. */
  reach?: number
  /** Seconds in when it looks its best, for previews. */
  peak?: number
  build(fx: Effect): void
}

export const defineEffect = (d: EffectDef): EffectDef => d
