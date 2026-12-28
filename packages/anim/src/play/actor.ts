import { clamp, hypot } from '@gf/core'
import { Vector3 } from 'three'
import { type Clip, findClip } from '../clip/clip.ts'
import { swingClip } from '../clip/swing.ts'
import { drawnOut, findAct, phasesFor, REST_OF } from './acts.ts'
import type { Playing } from './animator.ts'
import type { Carrying } from './carry.ts'
import type { AttackCue, CastCue, Ending, Entrance, Performer, ReactionKind, Surroundings } from './performer.ts'
import { Puppet } from './puppet.ts'
import { BLOWS } from './stretch.ts'

const UP = new Vector3(0, 1, 0)
const h = new Vector3()

/** Swings made from hit volumes, shared by everyone who fights the same way. */
const swings = new Map<string, Clip>()

/** The clip for an attack: one drawn for it if there is any, or a swing made to match its hits. */
export function attackClip(a: AttackCue, weapon: string, look = '', air = false): Clip | null {
  // Only a clip of exactly this name was drawn for these hits. A lookalike would swing where nothing is struck.
  const own = a.anim ? (findClip(`${look}/${a.anim}`) ?? findClip(a.anim)) : undefined
  if (own) return own
  if (a.volumes.length === 0) return findAct(a.anim || a.name, weapon, look)
  const t = a.timing
  const key = `${a.name}|${weapon}|${air ? 'air' : ''}|${t.windup.toFixed(3)}|${t.active.toFixed(3)}|${t.recovery.toFixed(3)}`
  let c = swings.get(key)
  if (!c) {
    c = swingClip({ name: a.name, weapon, volumes: a.volumes, timing: t, air })
    swings.set(key, c)
  }
  return c
}

/** Acts that are about being seen or not, rather than about moving. */
const UNSEEN = new Set(['underground', 'gone'])

/**
 * A person on stage. Games reach one through `anim.of(entity)`; scenes and
 * tools can drive one by hand.
 */
export class Actor extends Puppet implements Performer {
  /** The act under way. */
  private doing: Playing | null = null
  private blow: Playing | null = null
  private reacting: Playing | null = null
  private raised: Playing | null = null
  private spell: Playing | null = null
  private spellKey = ''
  /** Motions that carry on with the arms alone when the legs have somewhere to be. */
  private readonly loose = new Set<Playing>()
  /** What to do next, and in how many seconds. */
  private later: { left: number; run: () => void } | null = null
  private dead = false

  // --- acts -------------------------------------------------------------------

  act(name: string | null, seconds = Number.POSITIVE_INFINITY): Playing | null {
    this.later = null
    if (name === null) {
      if (this.doing && !this.doing.ended) this.end(this.doing, 0.24)
      this.doing = null
      if (this.shown < 1) this.fade(1, 0.2)
      return null
    }
    if (UNSEEN.has(name)) this.fade(0, 0.15)
    else if (name === 'vanish') this.fade(0, Math.min(seconds, 0.6), [0.55, 0.4, 1])
    else if (name === 'appear' || (this.shown < 1 && name !== 'burrow')) this.fade(1, 0.25, [0.55, 0.4, 1])
    const c = this.find(name)
    if (!c) return null
    const mark = c.markers.hit ?? c.markers.release
    let p: Playing
    if (c.loop) {
      // Standing around is what the body does by itself.
      if (c.name === this.legs.idle) return this.act(null)
      p = this.clips.play(c, { fade: 0.26, out: 0.3 })
      if (Number.isFinite(seconds)) this.later = { left: seconds, run: () => this.end(p, 0.3) }
    } else if (mark !== undefined && Number.isFinite(seconds)) {
      const rest = REST_OF[c.name]
      if (rest && seconds > mark + 0.3) {
        // A quick gesture after a long wait: hold the pose before it, then go.
        p = this.clips.play(findAct(rest, this.weapon, this.look) ?? c, { fade: 0.2, loop: true })
        this.later = {
          left: seconds - mark,
          run: () => {
            this.doing = this.clips.play(c, { fade: 0.08, phases: phasesFor(c, mark) ?? undefined, layer: p.layer })
            if (this.loose.has(p)) this.loose.add(this.doing)
          },
        }
      } else p = this.clips.play(c, { fade: clamp(seconds * 0.4, 0.05, 0.14), warp: drawnOut(c, seconds) })
    } else
      p = this.clips.play(c, {
        fade: clamp(seconds * 0.3, 0.06, 0.18),
        seconds: Number.isFinite(seconds) ? seconds : undefined,
        hold: seconds === Number.POSITIVE_INFINITY,
      })
    this.doing = p
    // Blows need the whole body. Everything else can be done on the move.
    if (c.markers.hit === undefined && !c.markers.jump) this.loose.add(p)
    return p
  }
  get trip() {
    const p = this.doing
    return p?.clip.def.travel && !p.ended && (p.loop || p.time < p.clip.length) && this.clips.on('full') === p ? p : null
  }

  private end(p: Playing, fade: number) {
    if (!p.ended && this.clips.on(p.layer) === p) this.clips.stop(p.layer, fade)
  }

  // --- fighting ----------------------------------------------------------------

  attack(a: AttackCue): Playing | null {
    this.revive()
    this.later = null
    this.carry('ready', true)
    const c = attackClip(a, this.weapon, this.look, this.airborne)
    if (!c) return null
    const { windup, active, recovery } = a.timing
    const marks = Object.keys(c.markers).length
    const phases = marks === 2 ? [windup, active, recovery] : marks === 1 ? [windup, active + recovery] : undefined
    this.blow = this.clips.play(c, {
      phases,
      seconds: phases ? undefined : windup + active + recovery,
      fade: Math.min(0.09, windup * 0.6),
      out: 0.2,
    })
    return this.blow
  }

  phase(name: 'windup' | 'active' | 'recovery') {
    const p = this.blow
    if (!p || p.ended || !p.warp) return
    const want = name === 'active' ? p.clip.markers.hit : name === 'recovery' ? p.clip.markers.end : undefined
    // Hit stop and slowed enemies can pull the picture and the rules apart. The rules win.
    if (want !== undefined && Math.abs(p.warp.when(want) - p.warp.when(p.time)) > 0.025) {
      p.seek(want)
      this.clips.inertia.start(0.06)
    }
  }

  charge(holding: boolean) {
    const p = this.blow
    if (!p || p.ended) return
    if (holding) p.pauseAt((p.clip.markers.hit ?? p.clip.length) * 0.64)
    else p.resume()
  }

  /** An attack was cut short. */
  attackEnded(cancelled: boolean) {
    if (cancelled && this.blow && !this.blow.ended) this.end(this.blow, 0.14)
    this.blow = null
  }

  react(kind: ReactionKind, direction: Vector3 | null, seconds: number) {
    if (this.dead) return
    this.later = null
    const from = direction ? this.side(direction) : 'front'
    const play = (name: string, o: Parameters<Puppet['play']>[1] = {}) => {
      this.reacting = this.play(name, { fade: 0.04, ...o })
    }
    if (direction && BLOWS[kind]) this.stretch.hit(h.copy(direction).applyAxisAngle(UP, -this.yaw), BLOWS[kind])
    switch (kind) {
      case 'flinch':
        if (seconds > 0.45) play('hit-heavy', { seconds: Math.max(0.5, seconds * 1.1) })
        else play(from === 'left' ? 'hit-left' : from === 'right' ? 'hit-left~' : `hit-${from}`, { seconds: Math.max(0.3, seconds * 1.2) })
        break
      case 'parried':
      case 'guardbreak':
        play('guard-break', { seconds: Math.min(1.1, seconds) })
        if (seconds > 1.3) this.later = { left: 1, run: () => this.reel(seconds - 1) }
        break
      case 'stagger':
        // The blow that did it still has to show.
        play('hit-heavy', { seconds: 0.62 })
        this.later = { left: Math.min(0.42, seconds * 0.4), run: () => this.reel(seconds - Math.min(0.42, seconds * 0.4)) }
        break
      case 'airborne':
        play(from === 'back' ? 'thrown~' : 'thrown', { fade: 0.08, loop: true })
        break
      case 'down':
        play('knockdown', { fade: 0.05, hold: true })
        if (seconds > 1.4) this.later = { left: 0.68, run: () => play('down', { fade: 0.2, loop: true }) }
        break
      case 'rising':
        play('get-up', { fade: 0.12, seconds: Number.isFinite(seconds) ? seconds : undefined })
        break
      case 'wallsplat':
        play('wall-splat', { fade: 0.04, seconds: Math.max(0.5, seconds), hold: true })
        break
    }
  }
  /** Out on their feet for `seconds`. */
  private reel(seconds: number) {
    const p = this.play('stagger', { fade: 0.2, loop: true })
    this.reacting = p
    if (p) this.later = { left: seconds, run: () => this.end(p, 0.3) }
  }

  jolt(strength: number, direction: Vector3 | null) {
    if (this.dead) return
    const back = direction && this.side(direction) === 'back'
    this.clips.play('jolt', { layer: 'add', weight: clamp(strength, 0, 1.4) * (back ? -0.7 : 1) })
    this.stretch.impact(3 + strength * 5)
  }

  /** Which side of the body a blow travelling this way strikes. */
  private side(direction: Vector3): 'front' | 'back' | 'left' | 'right' {
    const s = Math.sin(this.yaw)
    const c = Math.cos(this.yaw)
    const ahead = -direction.x * s - direction.z * c
    const left = -direction.x * c + direction.z * s
    if (Math.abs(ahead) >= Math.abs(left) * 0.8) return ahead < 0 ? 'front' : 'back'
    return left < 0 ? 'left' : 'right'
  }

  guard(up: boolean) {
    this.guarding = up
    if (up) {
      this.carry('ready', true)
      return this.raise(0.08)
    }
    if (this.raised) this.end(this.raised, 0.18)
    this.raised = null
  }
  /** Meant to be guarding, whatever else is going on. */
  private guarding = false
  private raise(fade: number) {
    this.raised = this.play('guard', { fade, loop: true })
    if (this.raised) this.loose.add(this.raised)
  }

  enter(how: Entrance) {
    if (how === 'none') return
    if (how === 'rise') {
      this.sunk = this.height * 0.9
      this.rising = this.sunk / 0.75
      this.doing = this.play('get-up', { seconds: 1.15, fade: 0 })
      this.fade(0, 0)
      this.fade(1, 0.35)
    } else if (how === 'drop') this.stretch.spring(9)
    else {
      this.fade(0, 0)
      this.fade(1, how === 'burst' ? 0.14 : 0.7, [0.6, 0.5, 1])
      if (how === 'burst') this.stretch.spring(12)
    }
  }
  /** How fast the body is coming up out of the ground, in m/s. */
  private rising = 0

  die(direction: Vector3 | null, how: Ending = 'fall') {
    if (this.dead) return
    this.dead = true
    this.later = null
    this.guarding = false
    this.raised = this.spell = this.doing = this.blow = null
    this.clips.stop('upper', 0.1)
    const from = direction ? this.side(direction) : 'front'
    const now = this.reacting && !this.reacting.ended ? this.reacting.clip.name : ''
    // Seconds until there is nothing left to act out.
    let over = 1.5
    if (/^(down|knockdown)/.test(now)) this.reacting = this.play('down', { fade: 0.2, hold: true, loop: false })
    else if (now.startsWith('thrown') || this.airborne) {
      this.reacting = this.play(from === 'back' ? 'thrown~' : 'thrown', { fade: 0.08, loop: true })
      this.falling = 0
    } else this.reacting = this.play(from === 'front' ? 'death-back' : 'death', { fade: 0.08, hold: true })
    this.face.hush()
    this.express('dead')
    if (how === 'fall') return
    if (how === 'burst') over = 0.08
    this.later = {
      left: how === 'burst' ? over : over * 0.55,
      run: () =>
        this.fade(
          0,
          how === 'burst' ? 0.1 : how === 'crumble' ? 1.1 : 1.5,
          how === 'crumble' ? [0, 0, 0] : how === 'burst' ? [1.6, 0.9, 0.4] : [0.55, 0.45, 1.1],
        ),
    }
  }
  /** Seconds spent falling after death, or null once down. */
  private falling: number | null = null

  revive() {
    if (!this.dead) return
    this.dead = false
    this.falling = null
    this.reacting = this.later = null
    this.clips.stop('full', 0.3)
    this.express('neutral')
    this.fade(1, 0.3)
  }

  override carry(to: Carrying, quick = false) {
    const { doing } = this
    const inTheMiddle =
      this.reacting?.ended === false || this.blow?.ended === false || (doing?.ended === false && !doing.loop && !doing.hold)
    if (to === 'rest' && !quick && inTheMiddle) return
    super.carry(to, quick)
  }

  // --- moving --------------------------------------------------------------------

  private get airborne() {
    return !this.moving.grounded && this.moving.mode !== 'ground'
  }

  moved(kind: string, speed: number) {
    if (this.dead) return
    const m = this.moving
    const flat = hypot(m.velocity.x, m.velocity.z)
    const busy = this.busy
    switch (kind) {
      case 'jump':
      case 'walljump':
        this.stretch.spring(Math.max(3, m.velocity.y))
        if (!busy) this.play('jump', { fade: 0.05, out: 0.18 })
        break
      case 'airjump':
        this.stretch.spring(Math.max(3, m.velocity.y))
        if (!busy) this.play('air-jump', { fade: 0.06, out: 0.18 })
        break
      case 'land':
        this.stretch.impact(speed)
        if (busy) break
        if (speed > 13) this.play('land-heavy', { fade: 0.03, out: 0.25 })
        // Whoever lands running just keeps running.
        else if (flat < 2.2 && speed > 3) this.play('land', { fade: 0.04, out: 0.25 })
        break
      case 'dodge': {
        if (busy === 'reacting') break
        this.attackEnded(true)
        const s = Math.sin(m.yaw)
        const c = Math.cos(m.yaw)
        const ahead = -m.velocity.x * s - m.velocity.z * c
        const left = -m.velocity.x * c + m.velocity.z * s
        if (Math.abs(left) > Math.abs(ahead) * 1.2) this.play(left > 0 ? 'dodge-left' : 'dodge-left~', { fade: 0.05 })
        else this.play(ahead < 0 ? 'dodge-back' : 'roll', { fade: 0.05 })
        break
      }
    }
  }

  private get busy(): 'reacting' | 'blow' | 'act' | null {
    if (this.reacting && !this.reacting.ended) return 'reacting'
    if (this.blow && !this.blow.ended) return 'blow'
    if (this.doing && !this.doing.ended && this.doing.layer === 'full') return 'act'
    return null
  }

  // --- magic -----------------------------------------------------------------------

  cast(cue: CastCue | null) {
    if (this.dead) return
    if (!cue) {
      if (this.spell) this.end(this.spell, 0.28)
      this.spell = null
      this.spellKey = ''
      return
    }
    if (cue.key === this.spellKey) {
      // Slowed and hurried casters drift away from their spell.
      const p = this.spell
      if (p && !p.ended && !p.loop && Math.abs(p.time - cue.time) > 0.08 && cue.time < p.clip.length) {
        p.seek(cue.time)
        this.clips.inertia.start(0.08)
      }
      return
    }
    this.spellKey = cue.key
    // Clips for casting with a staff want it in both hands.
    if (cue.clip.startsWith('staff-')) this.carry('ready', true)
    const p = this.play(cue.clip, { fade: cue.blend, from: cue.time, out: 0.3, layer: this.travelling ? 'upper' : 'full' })
    this.spell = p
    if (p) this.loose.add(p)
  }

  // --- each frame --------------------------------------------------------------------

  private get travelling() {
    const m = this.moving
    return !m.grounded || hypot(m.velocity.x, m.velocity.z) > 0.5
  }

  override update(dt: number, around: Surroundings = {}) {
    this.moving = around.state ?? this.state
    if (this.later && this.frozen <= 0) {
      this.later.left -= dt
      if (this.later.left <= 0) {
        const { run } = this.later
        this.later = null
        run()
      }
    }
    if (this.falling !== null) {
      // The throw has only just been ordered, so the feet are still down for a moment.
      this.falling += dt
      if (this.falling > 0.12 && this.moving.grounded) {
        this.falling = null
        this.reacting = this.play('knockdown', { fade: 0.05, hold: true })
        this.stretch.impact(9)
      }
    }
    const down = this.reacting && !this.reacting.ended ? this.reacting.clip.name : ''
    this.fallen = this.dead || /^(thrown|knockdown|down|get-up)/.test(down)
    if (this.sunk > 0) this.sunk = Math.max(0, this.sunk - this.rising * dt)
    // A parry or a flinch interrupts a guard that is still up.
    if (this.guarding && !this.dead && (!this.raised || this.raised.ended) && !this.busy) this.raise(0.12)
    // Legs take over from gestures as soon as there is somewhere to go, unless the clip itself does the walking.
    const { trip } = this
    for (const p of this.loose) {
      if (p.ended) this.loose.delete(p)
      else if (p !== trip) this.clips.move(p, this.travelling ? 'upper' : 'full')
    }
    super.update(dt, around)
  }
}
