import { type Entity, type Game, Order, Player, Transform, tune, yawOf } from '@gf/core'
import { lookFrom, Motor, type Pose, type Rig } from '@gf/movement'
import type { CuePoint, DialogueView, SpokenLine, StageCue } from '@gf/story'
import { Vector3 } from 'three'
import type { Bodies } from './bodies.ts'
import { FilmLight } from './film-light.ts'
import { type Bystander, clearView, coverOf, fitFov, framings, lift, openFace, openShot, type Setup, sittingFor } from './framing.ts'
import type { Sky } from './sky.ts'
import { entityOf, groundAt, standing } from './who.ts'

/** In a conversation the words take the lower third of the screen, so faces belong this far above its middle, in half pictures. */
const ABOVE_WORDS = 0.3

/** Up to this distance, in meters, a shot is about a face, and the camera keeps it where it was in the picture. */
const FACE = 4
/** Meters a face may move before the camera goes along, so that breathing and nodding don't rock the picture, and how far it goes at most. */
const STILL = 0.03
const FOLLOW = 0.7

/**
 * Holds one camera setup, moving slowly if it has somewhere to go. Cutting to
 * a new setup is instant, as in film. Only the hand-over from and to the
 * player's own camera is blended. Someone who stands up or leans over during
 * a close shot is followed; someone who walks off leaves the picture.
 */
export class FilmRig implements Rig {
  setup: Setup | null = null
  seconds = 6
  private time = 0
  private subject: Entity | null = null
  /** Where their eyes were at the cut, where they are now, and how far the camera went along. */
  private readonly eyes = new Vector3()
  private readonly now = new Vector3()
  private readonly moved = new Vector3()
  private readonly from = new Vector3()
  private readonly look = new Vector3()
  private readonly game: Game
  constructor(game: Game) {
    this.game = game
  }
  cut(s: Setup, seconds: number, subject: Entity | null = null) {
    this.setup = s
    this.seconds = Math.max(0.1, seconds)
    this.time = 0
    this.moved.set(0, 0, 0)
    this.subject = s.from.distanceTo(s.look) < FACE ? subject : null
    if (!this.find(this.eyes)) this.subject = null
  }
  private find(out: Vector3): boolean {
    const body = this.subject === null ? undefined : this.game.maybe('anim')?.of(this.subject)
    body?.socket('eyes', out)
    return body !== undefined
  }
  update(dt: number, out: Pose) {
    const s = this.setup
    if (!s) return
    this.time += dt
    const u = Math.min(1, this.time / this.seconds)
    const k = u * u * (3 - 2 * u)
    this.from.copy(s.from)
    if (s.to) this.from.lerp(s.to, k)
    this.look.copy(s.look)
    if (s.lookTo) this.look.lerp(s.lookTo, k)
    if (this.find(this.now)) {
      const gap = this.now.sub(this.eyes).sub(this.moved)
      const far = gap.length()
      if (far > STILL) this.moved.addScaledVector(gap, (1 - STILL / far) * (1 - Math.exp(-dt * 6))).clampLength(0, FOLLOW)
      this.from.add(this.moved)
      this.look.add(this.moved)
    }
    out.position.copy(this.from)
    lookFrom(this.from, this.look, 0, out.quaternion)
    const canvas = this.game.maybe('render')?.canvas
    out.fov = fitFov(s.fov, canvas ? canvas.clientWidth / Math.max(1, canvas.clientHeight) : 1.78)
  }
}

export const stageTuning = tune('kit.stage', {
  /** While playing, bodies nearer to the camera than this many meters thin out. 0 turns it off. */
  lens: 0.95,
})

/**
 * Puts the story in front of the camera: conversations are framed and lit by
 * who is speaking, and every cue of a scene moves someone, plays something, or
 * changes the picture.
 */
export class Stage {
  private readonly game: Game
  private readonly bodies: Bodies
  private readonly sky: Sky | null
  private readonly film: FilmRig
  private readonly light: FilmLight
  private giveBack: (() => void) | null = null
  private speaker = ''
  private framing = ''
  /** Alternates while one person keeps talking, so long speeches don't sit on one picture. */
  private takes = 0
  private readonly walking = new Map<Entity, { to: Vector3; from: Vector3; left: number; seconds: number }>()
  /** Everyone a scene has called on. They wait for their cues until it's over. */
  private readonly onSet = new Set<Entity>()

  constructor(game: Game, bodies: Bodies, sky: Sky | null = null) {
    this.game = game
    this.bodies = bodies
    this.sky = sky
    this.film = new FilmRig(game)
    this.light = new FilmLight(game)
    const { events } = game
    events.on('story:dialogue', ({ view }) => this.talk(view))
    events.on('story:line', ({ line, how }) => this.speak(line, how))
    events.on('story:cue', ({ cue }) => this.cue(cue))
    events.on('story:scene', ({ change }) => {
      if (change !== 'end' && change !== 'skip') return
      this.release()
      for (const e of this.onSet) this.bodies.release(e)
      this.onSet.clear()
    })
    game.system('fixed', Order.fixed.intent + 50, 'kit:stage', (dt) => this.walk(dt))
    // While playing, the camera is sometimes squeezed against someone. Films may stand as close as they like.
    game.system('update', Order.update.camera + 10, 'kit:lens', () => {
      const cam = game.maybe('camera')
      if (cam) game.maybe('anim')?.clearLens(cam.rig === cam.follow ? stageTuning.lens : 0)
    })
  }

  /** Keep someone where the scene wants them, instead of wandering out of the picture. */
  private hold(e: Entity | undefined) {
    if (e === undefined || this.onSet.has(e) || !this.game.service('story').scenes.playing) return
    this.onSet.add(e)
    this.bodies.borrow(e)
  }

  /** The camera belongs to the story right now. */
  get filming() {
    return this.giveBack !== null
  }

  private take() {
    const cam = this.game.maybe('camera')
    if (!cam || this.giveBack) return
    const back = cam.push(this.film, { seconds: 0.55 })
    this.giveBack = () => back({ seconds: 0.6 })
  }
  private release() {
    this.giveBack?.()
    this.giveBack = null
    this.light.off()
    this.speaker = this.framing = ''
    this.takes = 0
  }

  // --- conversations ---

  private talk(view: DialogueView | null) {
    const { game } = this
    const me = game.world.first(Player, Transform)
    if (!view) {
      if (!game.service('story').scenes.playing) this.release()
      this.bodies.attend(null)
      // A scene that's still going needs its cast.
      for (const e of this.onSet) this.bodies.borrow(e)
      return
    }
    const partner = view.with ? entityOf(game, view.with) : undefined
    if (me === undefined || partner === undefined) return
    this.bodies.attend([me, partner])
    const line = view.line
    if (!line) {
      // While the player decides, look at them listening.
      if (view.choices.length && this.framing !== 'choice') {
        this.framing = 'choice'
        this.shoot('over-shoulder', partner, me, view.dialogue, 12, ABOVE_WORDS)
      }
      return
    }
    const mine = line.who === 'you'
    const speaker = mine ? me : (entityOf(game, line.who) ?? partner)
    const listener = mine ? partner : me
    const named = line.camera && framings.has(line.camera) ? line.camera : null
    this.takes = this.speaker === line.who ? this.takes + 1 : 0
    const framing = named ?? (this.speaker === '' ? 'two-shot' : this.takes % 3 === 2 ? 'close' : 'over-shoulder')
    // Holding a picture is calmer than cutting on every line.
    if (this.speaker === line.who && !named && this.takes % 3 !== 2 && this.framing !== 'choice') return
    this.speaker = line.who
    this.framing = framing
    this.shoot(framing, speaker, listener, view.dialogue, Math.max(3, line.seconds), ABOVE_WORDS)
  }

  private speak(line: SpokenLine, how: string) {
    if (line.who === 'narrator') return
    const e = entityOf(this.game, line.who)
    if (e === undefined) return
    if (how === 'scene') this.hold(e)
    this.bodies.say(e, line.text, line.mood, line.seconds)
    if (line.gesture) this.bodies.play(e, line.gesture)
    if (line.look) {
      const at = entityOf(this.game, line.look)
      if (at !== undefined) this.bodies.lookAt(e, at)
    }
    // In a scene without shots of its own, at least show whoever is talking.
    if (how === 'scene' && !this.film.setup) this.shoot('two-shot', e, null, line.key, line.seconds)
  }

  /** `raise` lifts the subject in the picture, in half pictures, to keep a face out from behind the words. */
  private shoot(name: string, subject: Entity | Vector3, other: Entity | null, seed: string, seconds: number, raise = 0) {
    const framing = framings.get(name) ?? framings.get('wide')
    if (!framing) return
    const sitting = sittingFor(this.game, subject, other, seed)
    const people = this.bystanders(subject, sitting.subject)
    let setup = framing(sitting)
    const hidden = coverOf(this.game, setup.from, setup.look, setup.fov, people) > 0.2
    if (hidden && other === null && !(subject instanceof Vector3)) {
      const open = openFace(this.game, framing, sitting, people)
      setup = open.setup
      this.turned(subject, yawOf(open.facing.x, open.facing.z))
    } else if (hidden) {
      // The other side of the line between them may be free. If not, look for any angle that is.
      const across = framing({ ...sitting, side: sitting.side === 1 ? -1 : 1 })
      setup = coverOf(this.game, across.from, across.look, across.fov, people) <= 0.2 ? across : openShot(this.game, setup, people)
    }
    clearView(this.game, setup.from, setup.look)
    if (subject instanceof Vector3) this.light.off(0)
    else this.light.shine(subject, other, setup)
    lift(setup, raise)
    this.film.cut(setup, seconds, subject instanceof Vector3 ? null : subject)
    this.take()
  }

  /** Everyone else around, so that nobody's head fills a picture that isn't about them. */
  private bystanders(subject: Entity | Vector3 | undefined, at: Vector3): Bystander[] {
    const found: Bystander[] = []
    this.game.world.each([Motor, Transform], (e, _, t) => {
      if (e === subject || t.position.distanceToSquared(at) > 30 * 30) return
      const s = standing(this.game, e)
      if (s) found.push(s)
    })
    return found
  }

  /** Have someone face another way from one picture to the next, so nobody sees them turn. */
  private turned(e: Entity, yaw: number) {
    const { x, y, z } = this.game.world.need(e, Transform).position
    this.game.maybe('movement')?.place(e, x, y, z, yaw)
    this.bodies.face(e, yaw)
  }

  // --- scenes ---

  private pointOf(p: CuePoint): Vector3 {
    const e = p.who ? entityOf(this.game, p.who) : undefined
    if (e !== undefined) return this.game.world.need(e, Transform).position.clone()
    return new Vector3(p.x, groundAt(this.game, p.x, p.z), p.z)
  }

  private cue(c: StageCue) {
    const { game, bodies } = this
    switch (c.type) {
      case 'shot': {
        const who = c.look?.who ? entityOf(game, c.look.who) : undefined
        this.hold(who)
        const at = c.look
          ? this.pointOf(c.look)
          : (game.world.get(game.world.first(Player) ?? -1, Transform)?.position.clone() ?? new Vector3())
        if (c.from) {
          // Offsets are given from what's being looked at, so a scene works wherever it's set.
          const lift = who !== undefined ? 1.4 : 0.8
          const from = at.clone().add(new Vector3(...c.from))
          const to = c.to ? at.clone().add(new Vector3(...c.to)) : undefined
          const setup = openShot(game, { from, to, look: at.clone().setY(at.y + lift), fov: c.fov ?? 40 }, this.bystanders(who, at))
          clearView(game, setup.from, setup.look)
          if (who === undefined) this.light.off(0)
          else this.light.shine(who, null, setup)
          this.film.cut(setup, c.seconds || 4)
          this.take()
        } else {
          this.shoot(c.shot, who ?? at, null, c.shot, c.seconds || 4)
          if (c.fov && this.film.setup) this.film.setup.fov = c.fov
        }
        break
      }
      case 'move': {
        const e = entityOf(game, c.who)
        this.hold(e)
        if (e === undefined) break
        const to = this.pointOf(c.to)
        if (c.seconds <= 0) {
          this.walking.delete(e)
          game.maybe('movement')?.place(e, to.x, groundAt(game, to.x, to.z, to.y), to.z)
        } else {
          const from = game.world.need(e, Transform).position.clone()
          this.walking.set(e, { from, to, left: c.seconds, seconds: c.seconds })
        }
        break
      }
      case 'face': {
        const e = entityOf(game, c.who)
        this.hold(e)
        if (e === undefined) break
        const to = this.pointOf(c.toward)
        const p = game.world.need(e, Transform).position
        bodies.face(e, yawOf(to.x - p.x, to.z - p.z))
        break
      }
      case 'play': {
        const e = entityOf(game, c.who)
        this.hold(e)
        if (e !== undefined) bodies.play(e, c.clip)
        break
      }
      case 'effect':
        if (c.seconds > 0 || c.at) {
          const at = c.at ? this.pointOf(c.at) : this.film.setup?.look
          if (at) game.maybe('vfx')?.play(c.effect, { at })
        }
        break
      case 'color':
        this.sky?.mood(c.color, c.seconds)
        break
      default:
        // Fades and titles belong to the screen; see bind/talk.ts. Music listens to the story by itself.
        break
    }
  }

  /** Scenes move people by the clock, so everyone arrives exactly on cue. */
  private walk(dt: number) {
    for (const [e, w] of this.walking) {
      if (!this.game.world.exists(e)) {
        this.walking.delete(e)
        continue
      }
      w.left -= dt
      this.bodies.walkTo(e, w.to, w.left)
      if (w.left <= 0) this.walking.delete(e)
    }
  }
}
