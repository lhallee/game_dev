import { personById } from '@gf/ai'
import '@gf/ai/life/samples'
import { defineCharacter, dressFolk, folkById, looks } from '@gf/anim'
import { Voice } from '@gf/audio'
import { Combatant } from '@gf/combat'
import { defineComponent, type Entity, type Game, hash01, hashString, Order, Player, Transform, tune } from '@gf/core'
import { Interactable, type Passerby } from '@gf/story'
import type { TownPlan } from '@gf/world'
import { Vector3 } from 'three'
import { Every } from './bind/live.ts'
import type { Bodies } from './bodies.ts'
import type { TownsDef } from './define.ts'
import { openSpot } from './houses.ts'
import type { Nearby } from './nearby.ts'
import { dayOf, type Haunts, hauntsOf, type Resident, residentsOf, type Stay, stayAt } from './residents.ts'
import type { Sky } from './sky.ts'
import { TownSpots } from './spots.ts'
import { groundAt } from './who.ts'

export const folkTuning = tune('kit.folk', {
  /** Townsfolk within this many meters of the player get a body. */
  near: 70,
  /** They lose it again beyond this. */
  far: 95,
  /** The most that are out at once. Each costs about as much as a calm enemy. */
  most: 14,
  /** Different characters in a crowd. Each one takes a moment to build while the game loads. */
  looks: 8,
})

/** One of the many people of a town who aren't in the story. */
export const Townsperson = defineComponent('Townsperson', () => ({ id: '' }))

/** Ages and trades of the characters a crowd is made of, most needed first. The figures alternate. */
const WARDROBE = [
  { age: 33, trade: '' },
  { age: 27, trade: '' },
  { age: 9, trade: '' },
  { age: 46, trade: 'smith' },
  { age: 68, trade: '' },
  { age: 38, trade: '' },
  { age: 11, trade: '' },
  { age: 52, trade: 'farmer' },
  { age: 22, trade: 'farmer' },
  { age: 73, trade: '' },
  { age: 41, trade: '' },
  { age: 30, trade: 'smith' },
]
/** The most of a crowd that does the same thing. */
const SHARE: Readonly<Record<string, number>> = { work: 0.45, socialize: 0.4, play: 0.3, rest: 0.25 }
/** How long people try to get home, in seconds. Then something is in their way, and they're let go. */
const PATIENCE = 50
/** Close enough to a door to be gone behind it, in meters. A little more than how close people stop. */
const DOOR = 2.3
const ageGroup = (age: number) => (age < 14 ? 'child' : age < 60 ? 'grown' : 'old')

interface Town {
  plan: TownPlan
  people: Resident[]
  haunts: Haunts
  folk: string
  /** Everyone's day, worked out once each morning. */
  day: number
  days: Map<string, Stay[]>
  ready: boolean
}

/** Remarks can be written for everyone in the streets, for the old or the young, and for a trade. */
const speakerOf = (r: Resident): Passerby => ({
  id: r.id,
  name: '',
  roles: ['townsfolk', ageGroup(r.age), ...(r.work ? [r.work.trade] : [])],
})

/** Someone who is out and about. */
interface Walker {
  r: Resident
  e: Entity
  stay: Stay | null
  look: string
  /** When they set out for home. */
  left: number
}

/**
 * The ordinary people of every town. Each has a home, most have work, and all
 * of them spend their day accordingly, but only those near the player have a
 * body. They come out of their doors in the morning, fetch water, talk on the
 * square, let the children play, and go home when it gets dark or stormy.
 */
export class Townsfolk {
  private readonly game: Game
  private readonly bodies: Bodies
  private readonly sky: Sky
  private readonly nearby: Nearby
  private readonly folk: TownsDef['folk']
  private readonly prepare: (looks: readonly string[]) => Promise<void>
  private readonly spots: TownSpots
  private readonly towns = new Map<string, Town>()
  /** Whoever has a body now, by the id of the resident. */
  readonly out = new Map<string, Walker>()
  /** Those who died. */
  private readonly gone = new Set<string>()
  /** Those who fled into their houses, and when they'll dare to look out again. */
  private readonly hiding = new Map<string, number>()
  private readonly often = new Every(0.5)

  /** `prepare` builds characters ahead of time. */
  constructor(
    game: Game,
    bodies: Bodies,
    sky: Sky,
    nearby: Nearby,
    folk: TownsDef['folk'],
    prepare: (looks: readonly string[]) => Promise<void>,
  ) {
    this.game = game
    this.bodies = bodies
    this.sky = sky
    this.nearby = nearby
    this.folk = folk
    this.prepare = prepare
    nearby.onChange.push((plans) => this.learn(plans))
    this.spots = new TownSpots(game)
    const { events } = game
    events.on('combat:death', ({ entity }) => {
      for (const [id, w] of this.out)
        if (w.e === entity) {
          this.gone.add(id)
          this.out.delete(id)
        }
    })
    events.on('story:interact', ({ entity }) => {
      const w = [...this.out.values()].find((x) => x.e === entity)
      if (w) this.answer(w)
    })
    game.saves.register({
      key: 'kit.folk',
      version: 1,
      save: () => ({ gone: [...this.gone] }),
      load: (d: { gone: string[] }) => {
        this.gone.clear()
        for (const id of d.gone) this.gone.add(id)
      },
      reset: () => this.gone.clear(),
    })
    game.system('fixed', Order.fixed.logic + 25, 'kit:folk', (dt) => {
      if (this.often.due(dt)) this.update()
    })
  }

  /** Find out who lives in these places, and have their looks ready. */
  private async learn(plans: readonly TownPlan[]): Promise<void> {
    for (const [id, t] of this.towns) if (!plans.includes(t.plan)) this.towns.delete(id)
    await Promise.all(
      plans.map(async (plan) => {
        const folk = this.folkOf(plan)
        if (this.towns.has(plan.site.id) || !folk) return
        const people = residentsOf(plan)
        if (people.length === 0) return
        const town: Town = { plan, people, haunts: hauntsOf(plan), folk, day: -1, days: new Map(), ready: false }
        this.towns.set(plan.site.id, town)
        if (this.game.maybe('anim')) await this.prepare(this.wardrobe(folk))
        town.ready = true
      }),
    )
  }

  /** What kind of people live in a town, or null if a game wants it empty. */
  private folkOf({ site }: TownPlan): string | null {
    const { folk = 'plain' } = this
    if (folk === false) return null
    if (typeof folk === 'string') return folk
    const style = typeof site.style === 'string' ? site.style : site.style[0]
    const said = folk[site.id] ?? folk[style] ?? folk.default ?? 'plain'
    return said === false ? null : said
  }

  /** The characters a crowd of these people is made of. */
  private wardrobe(folk: string): string[] {
    const n = Math.max(3, Math.min(WARDROBE.length, Math.round(folkTuning.looks)))
    return WARDROBE.slice(0, n).map(({ age, trade }, i) => {
      const id = `folk/${folk}/${i}`
      if (!looks.has(id))
        defineCharacter({ ...dressFolk(folkById(folk), i + 1, { age, trade, figure: i % 2 ? 0.85 : 0.12 }), id, name: `${folk} ${i + 1}` })
      return id
    })
  }

  /** The character that suits someone's age and trade. Two people standing together shouldn't be twins. */
  private lookFor(r: Resident, folk: string, at: { x: number; z: number }): string {
    const all = this.wardrobe(folk).map((id, i) => ({ id, ...WARDROBE[i] }))
    const peers = all.filter((l) => ageGroup(l.age) === ageGroup(r.age))
    const colleagues = peers.filter((l) => l.trade === (r.work?.trade ?? ''))
    const { world } = this.game
    const worn = new Set<string>()
    for (const { e, look } of this.out.values()) {
      const p = world.get(e, Transform)?.position
      if (p && Math.hypot(p.x - at.x, p.z - at.z) < 22) worn.add(look)
    }
    const free = [colleagues, peers].map((l) => l.filter((x) => !worn.has(x.id))).find((l) => l.length)
    const from = free ?? [colleagues, peers, all].find((l) => l.length) ?? all
    return from[Math.floor(r.luck * from.length) % from.length].id
  }

  /** Everyone goes away at once, as when the player leaves for somewhere else. */
  clear() {
    for (const id of [...this.out.keys()]) this.vanish(id)
    this.hiding.clear()
    this.spots.clear()
  }

  /** Fill the streets as they'd be at this hour. */
  gather() {
    this.update(true)
  }

  private update(all = false) {
    const { game } = this
    const { here } = this.nearby
    if (!here) return
    this.spots.update(this.nearby.plans, here.x, here.z)
    const { hour } = this.sky
    const day = game.maybe('story')?.clock.day ?? 1
    const { conditions, now } = game.service('ai')
    const waiting: { r: Resident; town: Town; stay: Stay; d: number }[] = []
    for (const town of this.towns.values()) {
      if (!town.ready) continue
      if (town.day !== day) {
        town.day = day
        town.days.clear()
      }
      for (const r of town.people) {
        if (this.gone.has(r.id)) continue
        let hours = town.days.get(r.id)
        if (!hours) town.days.set(r.id, (hours = dayOf(r, town.haunts, day)))
        // Nobody who doesn't have to stays out in a storm.
        const stay = conditions.storm > 0.45 + 0.2 * r.luck ? null : stayAt(hours, hour)
        const w = this.out.get(r.id)
        if (w) {
          this.direct(w, stay, here)
          continue
        }
        if (!stay || (this.hiding.get(r.id) ?? 0) > now) continue
        const d = Math.hypot(stay.x - here.x, stay.z - here.z)
        if (d < folkTuning.near) waiting.push({ r, town, stay, d })
      }
    }
    const busy = new Map<string, number>()
    const count = (s: Stay | null) => busy.set(s?.doing ?? '', (busy.get(s?.doing ?? '') ?? 0) + 1)
    for (const w of this.out.values()) count(w.stay)
    waiting.sort((a, b) => a.d - b.d)
    for (const { r, town, stay, d } of waiting) {
      if (this.out.size >= folkTuning.most) break
      // A street needs children and gossips as much as it needs workers.
      if ((busy.get(stay.doing) ?? 0) >= folkTuning.most * (SHARE[stay.doing] ?? 0.3)) continue
      const from = this.entrance(r, town, stay, all, d)
      if (!from) continue
      this.enter(r, town, stay, from)
      count(stay)
      // Making one takes a few milliseconds, so they come one at a time.
      if (!all) break
    }
  }

  /** Where someone can appear without anyone noticing: already in place if nobody is looking, or else out of their own door. */
  private entrance(r: Resident, town: Town, stay: Stay, all: boolean, d: number): { x: number; z: number } | null {
    const { here } = this.nearby
    const a = hash01(hashString(r.id)) * Math.PI * 2
    const out = Math.min(stay.radius * 0.7, 5) * Math.sqrt(r.luck)
    const there = openSpot(town.plan, stay.x + Math.cos(a) * out, stay.z + Math.sin(a) * out)
    if (all || !this.seen(there)) return there
    if (here && Math.hypot(r.home.x - here.x, r.home.z - here.z) < folkTuning.far * 0.9) return r.home
    return d > 45 ? there : null
  }
  private seen({ x, z }: { x: number; z: number }) {
    return this.game.service('ai').conditions.seen(new Vector3(x, groundAt(this.game, x, z) + 1, z))
  }

  private enter(r: Resident, town: Town, stay: Stay, at: { x: number; z: number }) {
    const { game } = this
    const { life } = game.service('ai')
    const group = ageGroup(r.age)
    const kind = personById(group === 'child' ? 'child' : group === 'old' ? 'elder' : r.work?.trade === 'smith' ? 'artisan' : 'villager')
    const e = life.settle(kind, new Vector3(at.x, groundAt(game, at.x, at.z), at.z), {
      home: this.point(r.home),
      yaw: r.luck * Math.PI * 2,
      task: this.task(stay),
    })
    const { world } = game
    world.add(e, Townsperson({ id: r.id }))
    if (!world.has(e, Voice)) world.add(e, Voice({ name: kind.voice || r.id, body: 'flesh' }))
    const look = this.lookFor(r, town.folk, at)
    if (game.maybe('anim')) this.bodies.dress(e, look, group === 'child' ? 0.92 + 0.14 * r.luck : 0.96 + 0.07 * r.luck)
    // Only those with something to say invite a word.
    if (game.maybe('story')?.barks.has(speakerOf(r), 'greet'))
      world.add(e, Interactable({ label: game.strings.t('use.talk'), range: 2.2, height: 1.4, priority: -0.4 }))
    this.out.set(r.id, { r, e, stay, look, left: 0 })
  }

  /** How the story knows one of them, or null for anyone else. */
  speaker(e: Entity): Passerby | null {
    const id = this.game.world.get(e, Townsperson)?.id
    const w = id === undefined ? undefined : this.out.get(id)
    return w ? speakerOf(w.r) : null
  }

  private point({ x, z }: { x: number; z: number }) {
    return new Vector3(x, groundAt(this.game, x, z), z)
  }
  private task(stay: Stay) {
    return { doing: stay.doing, at: this.point(stay), radius: stay.radius, acts: stay.acts }
  }

  /** Send someone on to the next thing, or home. */
  private direct(w: Walker, stay: Stay | null, here: { x: number; z: number }) {
    const { game } = this
    const ai = game.service('ai')
    const p = game.world.get(w.e, Transform)?.position
    const mind = ai.mind(w.e)
    if (!p || !mind) {
      this.out.delete(w.r.id)
      return
    }
    const away = Math.hypot(p.x - here.x, p.z - here.z)
    if (away > folkTuning.far) return this.vanish(w.r.id)
    const afraid = mind.recall('danger') !== undefined
    const home = Math.hypot(p.x - w.r.home.x, p.z - w.r.home.z)
    if (home < DOOR && (afraid || !stay)) {
      if (afraid) this.hiding.set(w.r.id, ai.now + 20 + 25 * w.r.luck)
      return this.vanish(w.r.id)
    }
    // Nobody has to walk all the way home when nobody is watching.
    if (!stay && ((away > 18 && !this.seen(p)) || (!w.stay && ai.now - w.left > PATIENCE))) return this.vanish(w.r.id)
    if (stay === w.stay) return
    w.stay = stay
    w.left = ai.now
    ai.life.assign(w.e, stay ? this.task(stay) : { doing: 'rest', at: this.point(w.r.home), radius: 0.5, acts: ['idle'] })
  }

  private vanish(id: string) {
    const w = this.out.get(id)
    this.out.delete(id)
    if (w && this.game.world.exists(w.e) && !this.game.world.get(w.e, Combatant)?.dead) this.game.world.destroy(w.e)
  }

  /** The player spoke to one of them. */
  private answer(w: Walker) {
    const { game } = this
    const me = game.world.first(Player, Transform)
    const mind = game.service('ai').mind(w.e)
    if (me !== undefined && mind) {
      mind.legs.lookAt(me)
      if (mind.recall('seated') !== true) mind.pose('nod', 1.4)
      game.timeline.after(4, () => {
        if (!mind.dead) mind.legs.lookAt(null)
      })
    }
    game.maybe('story')?.barks.say(speakerOf(w.r), 'greet', true)
  }
}
