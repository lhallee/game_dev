import { Combatant } from '@gf/combat'
import { at, type Element, type Entity, hypot, Order, Transform } from '@gf/core'
import { Caster, type SpellDef, SpellHand, spellsIn } from '@gf/magic'
import { spellbook } from '@gf/magic/book/index'
import { leadOf, momentsOf, type SpellScene, sceneLength, sceneOf } from '@gf/magic/book/scenes'
import { Motor, touchControls } from '@gf/movement'
import { Vector3 } from 'three'
import { type DemoContext, demo } from '../demo.ts'
import { groundHeight, PLACES, type Theater, theater } from './lib/theater.ts'

const params = new URLSearchParams(location.search)
const number = (name: string, otherwise: number) => (params.has(name) ? Number(params.get(name)) : otherwise)

export default demo({
  title: 'Magic',
  about:
    'A valley to cast every spell in the book. Click to walk in, and use 1 to 8. Aim at the wood, the tower, or the lake, and see what stays changed.',
  techniques: ['magic'],
  shotAt: 1.5,
  /**
   * `?spell=` films one spell, `?reel=a,b,c` several in a row, and `?play` puts
   * a person in charge even for a screenshot. `land=0` draws plain hills, which
   * is many times faster. Also `hour`, `bias`, `tower=0`, `wood=0`.
   * `&with=games/my-game/src/spells.ts` adds every spell those files export.
   */
  async setup(ctx) {
    const film = (params.has('shot') || params.has('reel') || params.has('spell')) && !params.has('play')
    const mine = spellsIn(ctx.brought).filter((s) => !spellbook.includes(s))
    const reel = (params.get('reel') ?? params.get('spell') ?? mine[0]?.id ?? 'candle-to-sun').split(',')
    const opener = [...mine, ...spellbook].find((s) => s.id === reel[0])
    if (!opener) throw new Error(`No spell named "${reel[0]}". Pick from: ${[...mine, ...spellbook].map((s) => s.id).join(', ')}`)
    const first = sceneOf(opener)
    const stage = await theater(ctx, {
      hour: number('hour', film ? (first.hour ?? 19.35) : 19.1),
      bias: number('bias', film ? (first.bias ?? -0.35) : -0.25),
      caster: film ? first.caster : [0, 9, 0],
      tower: params.get('tower') !== '0',
      wood: params.get('wood') !== '0',
      land: params.get('land') !== '0',
      play: !film,
      spells: mine,
    })
    if (film) new Projector(ctx, stage, reel)
    else play(ctx, stage, mine)
  },
})

/** Spells on the bar at once. */
const HAND = 8
const TINT: Record<Element, string> = {
  physical: '#dcd3ff',
  fire: '#ff9d5c',
  frost: '#a9e6ff',
  lightning: '#c9c2ff',
  wind: '#c8f2dc',
  water: '#6fb7ff',
  earth: '#d9b98a',
  nature: '#a5e578',
  light: '#ffe9a8',
  void: '#c58cff',
}

/** Hand the valley to whoever is at the keyboard, gamepad, or touch screen. */
function play({ game, render }: DemoContext, stage: Theater, mine: SpellDef[]) {
  const { magic, hero } = stage
  const canvas = render.renderer.domElement as HTMLCanvasElement
  const input = game.attachInput(canvas)
  // The gallery turns the view by dragging. Here the camera follows the caster instead.
  for (const kind of ['pointermove', 'wheel']) canvas.addEventListener(kind, (e) => e.stopImmediatePropagation())
  let touch = false
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return input.lockPointer()
    if (!touch) touchControls(game, canvas.parentElement as HTMLElement)
    touch = true
  })

  const hand = game.world.get(hero, SpellHand) ?? game.world.add(hero, SpellHand())
  // Whoever brought spells came to try those.
  const book = [...new Set([...mine.map((s) => s.id), ...magic.book.keys()])]
  let page = 0
  const deal = () => {
    hand.slots = Array.from({ length: HAND }, (_, i) => book[page * HAND + i] ?? '')
    hand.selected = 0
  }
  deal()
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyT') {
      page = (page + 1) % Math.ceil(book.length / HAND)
      deal()
    }
    if (e.code === 'Backspace') stage.reset()
  })

  const ui = document.getElementById('ui')
  const bar = document.createElement('div')
  bar.style.cssText =
    'position:absolute;left:0;right:0;bottom:22px;text-align:center;font:500 14px/1.7 system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000c;pointer-events:none'
  const spells = document.createElement('div')
  const note = document.createElement('div')
  note.style.opacity = '.8'
  bar.append(spells, note)
  ui?.append(bar)
  let shown = ''
  let fallen = 0
  game.system('update', Order.update.ui, 'magic:bar', (dt) => {
    // Beaten targets get up again after a while.
    fallen = stage.targets.some((e) => !game.world.exists(e) || game.world.get(e, Combatant)?.dead) ? fallen + dt : 0
    if (fallen > 5) stage.raise()
    const casting = magic.casts.get(hero)?.spell.id
    const { refused } = hand
    const why = refused && game.time.elapsed - refused.at < 1.4 ? `${magic.spell(refused.spell).name}: ${refused.why}` : ''
    const state = JSON.stringify([hand.slots, hand.selected, casting, why])
    if (state === shown) return
    shown = state
    spells.replaceChildren(
      ...hand.slots.flatMap((id, i) => {
        if (!id) return []
        const spell = magic.spell(id)
        const on = id === casting || i === hand.selected
        const style = `margin:0 9px;color:${TINT[spell.element]};opacity:${on ? 1 : 0.72};${on ? 'text-decoration:underline;text-underline-offset:4px' : ''}`
        return Object.assign(document.createElement('span'), { textContent: `${i + 1} ${spell.name}`, style })
      }),
    )
    note.textContent =
      why || 'Hold a number to cast, let go to release · T more spells · R the greatest one · Backspace puts the valley back'
  })
}

/** Plays scenes one after another, with a bot to do the casting. */
class Projector {
  private readonly ctx: DemoContext
  private readonly stage: Theater
  private readonly list: { spell: SpellDef; scene: SpellScene; start: number; length: number }[] = []
  private now = -1
  /** Seconds into the film, and into this scene. One clock for all of them, so that no scene starts late. */
  private clock = 0
  private t = 0
  private done = { cast: false, letGo: false, aimed: false, thrown: false }
  private foe: Entity | null = null

  constructor(ctx: DemoContext, stage: Theater, reel: string[]) {
    this.ctx = ctx
    this.stage = stage
    let start = 0
    for (const id of reel) {
      const spell = stage.magic.spell(id)
      const scene = sceneOf(spell)
      const length = sceneLength(spell, scene)
      this.list.push({ spell, scene, start, length })
      start += length
    }
    this.begin(0)
    // Pictures are taken by counting frames, so each one has to move the clock. Nobody can see hit stop in them anyway.
    if (params.has('shot')) Object.assign(ctx.game.time, { hitStop() {}, slowMo() {} })
    ctx.game.system('fixed', Order.fixed.intent + 50, 'theater:bot', (dt) => this.step(dt))
  }

  private begin(i: number) {
    const { ctx, stage } = this
    const { scene } = this.list[i]
    this.now = i
    this.t = this.clock - this.list[i].start
    this.done = { cast: false, letGo: false, aimed: false, thrown: false }
    stage.reset(scene.caster ?? [0, 9, 0])
    if (this.foe !== null) ctx.game.world.destroy(this.foe)
    this.foe = null
    if (scene.ruin) {
      const { x, z } = PLACES.tower
      for (const [dx, y, dz] of [
        [1.5, 3, 2.5],
        [-1.5, 7, 2],
        [2, 11, 0.5],
      ])
        ctx.game.events.emit('world:impact', {
          at: new Vector3(x + dx, groundHeight(x, z) + y, z + dz),
          radius: 4,
          power: 42,
          // Away from the caster, who would otherwise be too busy with flying stones to mend anything.
          direction: new Vector3(-0.2, 0, -1).normalize(),
          element: 'physical',
        })
    }
    const env = ctx.render.environment
    env.setTimeOfDay(number('hour', scene.hour ?? 19.35))
    env.exposureBias = number('bias', scene.bias ?? -0.35)
    ctx.look(scene.from, scene.at, scene.fov ?? 55)
  }

  private step(dt: number) {
    const { magic, hero } = this.stage
    const { spell, scene, length } = this.list[this.now]
    const { done } = this
    const place = ([x, z]: [number, number]) => new Vector3(x, groundHeight(x, z), z)
    const when = momentsOf(spell, scene)
    const go = when.release - 0.05
    const lead = leadOf(scene)
    if (scene.incoming && !done.thrown) this.incoming(scene, go)
    if (!done.cast && this.t >= lead) done.cast = magic.cast(hero, spell.id, { point: place(scene.aim) })
    this.clock += dt
    this.t += dt
    const letGo = spell.style.kind === 'channel' ? go + (scene.hold ?? 0) : lead + (scene.hold ?? Number.POSITIVE_INFINITY)
    if (!done.letGo && this.t >= letGo) {
      done.letGo = true
      magic.release(hero)
    }
    if (scene.then && !done.aimed && this.t >= go + (scene.thenAt ?? 1)) {
      done.aimed = true
      magic.aim(hero, { point: place(scene.then) })
    }
    if (this.t >= length && this.now + 1 < this.list.length) this.begin(this.now + 1)
  }
  /** Someone across the field throws a spell, so that it lands a moment after the caster's own. */
  private incoming(scene: SpellScene, go: number) {
    const { magic, hero } = this.stage
    const { world } = this.ctx.game
    const [x, z] = scene.aim
    if (this.foe === null) {
      const from = world.need(hero, Transform).position
      const yaw = Math.atan2(from.x - x, from.z - z) + Math.PI
      this.foe = world.spawn(
        at(x, groundHeight(x, z), z, yaw),
        Motor({ yaw }),
        Combatant({ team: 'targets', hp: 300, maxHp: 300 }),
        Caster({ spells: [scene.incoming as string], mana: 500, maxMana: 500 }),
      )
      return
    }
    const spell = magic.spell(scene.incoming as string)
    const speed = spell.deliver?.find((d) => d.kind === 'bolt')?.speed ?? 60
    const from = world.need(hero, Transform).position
    const flight = hypot(from.x - x, from.z - z) / speed
    if (this.t < go + 0.1 - flight - spell.timing.gather - (spell.timing.hold ?? 0)) return
    this.done.thrown = true
    magic.cast(this.foe, spell.id, { target: hero })
  }
}
