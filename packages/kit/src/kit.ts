import { Combatant } from '@gf/combat'
import { applyTunables, type Entity, Game, hypot, MemoryStorage, Order, Player, Transform, yawToDir } from '@gf/core'
import { Motor, OrbitRig } from '@gf/movement'
import type { LandService, LandSource, LatLon, Towns } from '@gf/world'
import { Vector3 } from 'three'
import { Ahead } from './ahead.ts'
import { bearingToYaw } from './bearing.ts'
import { bindBosses } from './bind/boss.ts'
import { bindChatter } from './bind/chatter.ts'
import { bindHud } from './bind/hud.ts'
import { bindMap } from './bind/map.ts'
import { bindMenus } from './bind/menus.ts'
import { bindPhoto } from './bind/photo.ts'
import { bindSaves, PlayClock, type SaveControls } from './bind/saves.ts'
import { bindSettings } from './bind/settings.ts'
import { bindTalk, type Curtain } from './bind/talk.ts'
import { Bodies } from './bodies.ts'
import { Cast } from './cast.ts'
import { checkGame } from './check.ts'
import { clearingsOf, keepClear, lane } from './clearings.ts'
import { bindConsole } from './console.ts'
import type { GameDef, StartOptions } from './define.ts'
import { clearFallen } from './feel/fallen.ts'
import { bindFoes } from './foes.ts'
import { bindHero, placeHero } from './hero.ts'
import { Doorsteps, openView } from './houses.ts'
import { storyAt } from './later.ts'
import { installModules, installUi, type Screen } from './modules.ts'
import { Nearby } from './nearby.ts'
import { bindSenses } from './senses.ts'
import { Sky } from './sky.ts'
import { Stage } from './stage.ts'
import { Townsfolk } from './townsfolk.ts'
import { groundAt } from './who.ts'

/** Meters an hour on foot, for how late it is after traveling. */
const STROLL = 4500

export type KitState = 'loading' | 'title' | 'playing' | 'fallen' | 'over'

/**
 * A running game. It joins the engine's parts and moves between the title
 * screen, loading, play, defeat, and the ending.
 *
 * `setup` and `begin` in `defineGame` receive it. Everything in the engine is
 * within reach through `kit.game`.
 */
export class Kit {
  readonly game: Game
  readonly def: GameDef
  readonly land: LandService
  readonly bodies: Bodies
  readonly cast: Cast
  readonly stage: Stage
  readonly sky: Sky
  readonly saves: SaveControls
  /** The ordinary people of every town, or null in a world without them. */
  readonly folk: Townsfolk | null
  state: KitState = 'loading'

  private readonly screen: Screen | null
  private readonly curtain: Curtain
  private readonly clock: PlayClock
  private readonly orbit: OrbitRig | null
  private readonly soon: Ahead
  private readonly doors: Doorsteps
  private readonly nearby: Nearby
  /** Counts comings and goings, so whatever was still on its way when the player left does nothing on arrival. */
  private turn = 0
  private framed = false
  private opening = { yaw: 0, time: 0 }

  /** Build a game and everything in it. It's ready for `toTitle` or `newGame` when this resolves. */
  static async create(def: GameDef, screen: Screen | null = null, o: StartOptions = {}): Promise<Kit> {
    if (def.tuning) applyTunables(def.tuning)
    const game = new Game({ id: def.id, storage: o.forget || !screen ? new MemoryStorage() : undefined })
    // The menus come first, so there is something to look at while the rest gets ready.
    await installUi(game, def, screen)
    const { menus, screens } = game.service('ui')
    menus.title.title.value = def.title
    menus.title.tagline.value = def.tagline ?? ''
    menus.title.version.value = def.version ?? ''
    menus.title.seal.value = def.id
    menus.loading.tips.value = [...(def.tips ?? [])]
    menus.loading.place.value = def.title
    void screens.open('loading')
    const report = (step: string, share: number) => {
      menus.loading.step.value = `load.${step}`
      menus.loading.progress.value = share
    }
    report('engine', 0)
    const { land } = def.world
    const source = typeof land === 'function' ? await land() : land
    await installModules(game, def, source, screen, (share) => report('engine', share * 0.5))
    const sky = await Sky.create(game, {
      date: def.world.date,
      hour: def.world.hour,
      weather: def.world.weather,
      snow: def.world.snow,
      seed: def.world.seed,
      colors: def.look?.colors,
    })
    const kit = new Kit(game, def, screen, sky, o)
    report('engine', 0.55)
    if (screen) {
      const { combatFeel, gearView } = await import('./feel/index.ts')
      combatFeel(game)
      gearView(game)
    }
    await def.setup?.(kit)
    const problems = checkGame(game, def, kit.cast)
    if (problems.length) throw new Error(`"${def.title}" names things that don't exist:\n  ${problems.join('\n  ')}`)
    // Everything listens now, so let each part hear the player's settings.
    game.service('ui').settings.announce()
    return kit
  }

  private constructor(game: Game, def: GameDef, screen: Screen | null, sky: Sky, o: StartOptions) {
    this.game = game
    this.def = def
    this.screen = screen
    this.sky = sky
    this.land = game.service('land')
    this.bodies = new Bodies(game, { player: def.hero?.look })
    this.stage = new Stage(game, this.bodies, sky)
    this.doors = new Doorsteps(game)
    this.cast = new Cast(game, this.bodies, this.doors, def.roles)
    this.clock = new PlayClock(game)
    bindHero(game, def.hero ?? {}, this.bodies)
    bindFoes(game)
    clearFallen(game)
    keepClear(game, clearingsOf(def, this.land.source))
    this.soon = new Ahead(game)
    this.nearby = new Nearby(game)
    bindSettings(game, { quality: o.quality })
    bindHud(game)
    bindMenus(game)
    bindBosses(game, this.bodies)
    this.curtain = bindTalk(game).curtain
    bindMap(game, def.world.fastTravel === false ? undefined : (place) => this.depart(place))
    bindConsole(this)
    bindPhoto(game)
    const { towns } = def.world
    const peopled = game.maybe('ai') && towns !== false && towns?.folk !== false
    this.folk = peopled ? new Townsfolk(game, this.bodies, sky, this.nearby, towns?.folk, (looks) => this.soon.prepare(looks)) : null
    if (game.maybe('ai')) bindSenses(game, sky, this.nearby)
    bindChatter(game, this.folk)
    this.saves = bindSaves(game, this.clock, (slot) => void this.load(slot))
    this.orbit = game.maybe('camera') ? new OrbitRig({ interactive: false }) : null

    const { menus } = game.service('ui')
    menus.title.actions.resume = () => {
      const newest = game.saves.list()[0]
      if (newest) void this.load(newest.slot)
    }
    menus.newGame.actions.start = () => void this.newGame()
    menus.pause.actions.quit = () => void this.toTitle()
    menus.credits.sections.value = this.credits()
    menus.death.actions.choose = (id) => void this.afterDefeat(id)
    menus.victory.actions.done = () => void this.rollCredits()
    game.events.on('combat:death', ({ entity }) => {
      if (entity === this.player && this.state === 'playing') void this.fall()
    })
    game.events.on('story:ending', ({ name }) => void this.finish(name))
  }

  get player(): Entity | undefined {
    return this.game.world.first(Player, Transform)
  }

  // --- where things are ---

  /** Turn any way of naming a spot into world coordinates: the middle of a place, or with `stand` where someone there would be. */
  spot(at: readonly [x: number, z: number] | LatLon | string, stand = false): { x: number; z: number } {
    if (typeof at === 'string') {
      const { places } = this.game.service('story')
      return stand ? places.standAt(at) : places.positionOf(at)
    }
    if ('lat' in at) {
      const { frame } = this.land.source
      if (!frame) throw new Error('This land is invented, so it has no latitudes. Give the spot in meters: [x, z].')
      const p = frame.toWorld(at.lat, at.lon)
      return { x: p.x, z: p.z }
    }
    return { x: at[0], z: at[1] }
  }
  /**
   * The ground this many meters in front of the player, and to their right.
   * Front is where the camera looks, or without one where they face. For
   * tests, tools, and surprises.
   */
  ahead(forward: number, right = 0): Vector3 {
    const e = this.player
    const p = new Vector3()
    if (e !== undefined) p.copy(this.game.world.need(e, Transform).position)
    const turned = e === undefined ? 0 : (this.game.world.get(e, Motor)?.yaw ?? 0)
    const way = this.game.maybe('camera')?.forward() ?? yawToDir(turned, new Vector3())
    const length = hypot(way.x, way.z) || 1
    const [x, z] = [way.x / length, way.z / length]
    p.x += x * forward - z * right
    p.z += z * forward + x * right
    p.y = groundAt(this.game, p.x, p.z, p.y)
    return p
  }
  private get start() {
    const first = this.def.content?.all('campaign')[0]?.begin?.place
    return this.def.world.start ?? (typeof first === 'string' ? first : (first?.id ?? ''))
  }

  // --- coming and going ---

  /** Show the world from outside, with the title over it. */
  async toTitle(): Promise<void> {
    const mine = await this.leave('')
    const { game, def, orbit } = this
    game.saves.reset()
    const { distance = 34, height = 9, facing = def.world.facing ?? 0, hour, at } = def.look?.opening ?? {}
    const { x, z } = this.spot(at ?? this.start)
    game.maybe('story')?.clock.set(1, hour ?? def.world.hour ?? 9)
    this.sky.jump()
    await this.land.load(x, z, 24)
    const { towns } = this.land.source as { towns?: Towns }
    const plans = await towns?.near(x - distance, z - distance, x + distance, z + distance)
    this.nearby.around = { x, z }
    if (orbit) this.frame(orbit, x, z, distance, height, openView(plans ?? [], x, z, distance, bearingToYaw(facing)))
    if (!(await this.show(mine))) return
    this.state = 'title'
    void game.service('ui').screens.open('title')
  }

  /**
   * Compose the picture behind the title: the place stands right of the
   * middle, away from the menu, under a horizon in the upper half.
   */
  private frame(orbit: OrbitRig, x: number, z: number, distance: number, height: number, yaw: number) {
    const { game, land } = this
    const ahead = yawToDir(yaw, new Vector3())
    const eye = { x: x - ahead.x * distance, z: z - ahead.z * distance }
    const ground = groundAt(game, x, z)
    // On a slope the camera could end up inside the hill behind it.
    const lift = Math.max(height, groundAt(game, eye.x, eye.z, ground) - ground + 4)
    const aside = distance * 0.17
    orbit.center = new Vector3(x + ahead.z * aside, ground + lift * 0.72, z - ahead.x * aside)
    orbit.distance = distance
    orbit.pitch = -Math.atan2(lift * 0.28, distance)
    orbit.spin = 0
    this.opening = { yaw, time: 0 }
    orbit.yaw = yaw
    if (!this.framed) {
      this.framed = true
      // It sways by a few degrees, so the lane has to be a little wider than the view at its start.
      lane(game, eye.x, eye.z, x, z, 11)
      land.track(new Vector3(eye.x, ground, eye.z))
      game.system('update', Order.update.camera - 20, 'kit:opening', (dt) => {
        if (this.state !== 'title') return
        this.opening.time += dt
        orbit.yaw = this.opening.yaw + Math.sin(this.opening.time * 0.05) * 0.12
      })
    }
    const camera = game.service('camera')
    camera.use(orbit, { seconds: 0 })
    camera.snap()
  }

  /**
   * Begin the story from the start. For trying things out, `from` names a later
   * part to begin at: an act, a chapter, or a beat. A simulated player plays up
   * to there first, so quests, items, and everyone's memory fit.
   */
  async newGame(from?: string): Promise<void> {
    const mine = await this.leave(this.def.title)
    const { game, def } = this
    game.saves.reset()
    this.chooseDifficulty()
    const story = game.maybe('story')
    if (from !== undefined && !story) throw new Error(`There is no "${from}" to begin at, because this game has no story.`)
    const later = from === undefined || !story ? null : storyAt(def, story.content, from, story.places.project)
    const near = later ?? this.spot(this.start)
    await this.doors.learn(near.x, near.z)
    const { x, z } = later ?? this.spot(this.start, true)
    await this.land.load(x, z, 48)
    if (mine !== this.turn) return
    const yaw = later?.yaw ?? bearingToYaw(def.world.facing ?? 0)
    placeHero(game, def.hero ?? {}, x, z, yaw)
    story?.clock.set(1, def.world.hour ?? 9)
    this.followPlayer(yaw)
    await def.begin?.(this)
    if (later) story?.load(later.save)
    this.sky.jump()
    if (!(await this.show(mine))) return
    this.resume()
    if (later) return
    if (story && def.content?.all('campaign').length) story.campaign.begin()
    story?.checkpoints.set()
  }

  /**
   * Take the player somewhere else, behind the loading screen. The clock moves
   * on by as long as the walk would take, unless `hours` says otherwise.
   */
  async travel(to: Parameters<Kit['spot']>[0], o: { hours?: number } = {}): Promise<boolean> {
    const { game } = this
    const e = this.player
    if (e === undefined || this.state !== 'playing') return false
    const story = game.maybe('story')
    const from = game.world.need(e, Transform).position.clone()
    const mine = await this.leave(typeof to === 'string' && story ? story.nameOf(to, 'place') : '')
    const middle = this.spot(to)
    await this.doors.learn(middle.x, middle.z)
    const { x, z } = this.spot(to, true)
    await this.land.load(x, z, 48)
    if (mine !== this.turn) return false
    const yaw = game.world.get(e, Motor)?.yaw ?? 0
    placeHero(game, this.def.hero ?? {}, x, z, yaw)
    const hours = o.hours ?? hypot(x - from.x, z - from.z) / STROLL
    if (hours > 0) story?.clock.advance(hours)
    this.followPlayer(yaw)
    this.sky.jump()
    if (!(await this.show(mine))) return false
    this.resume()
    return true
  }
  /** Travel from the map. Not out of a fight, and not in the middle of a scene. */
  private depart(place: string) {
    const { game } = this
    const me = this.player
    const combat = game.maybe('combat')
    if (me === undefined) return
    const here = game.world.need(me, Transform).position
    const hunted = combat?.near(here, 45, (e) => combat.hostile(e, me) && !game.world.get(e, Combatant)?.dead).length
    if (hunted || game.maybe('story')?.busy) {
      const { hud, t } = game.service('ui')
      hud.toast.emit({ icon: 'warning', title: t('travel.notNow'), tone: 'bad' })
      return
    }
    void this.travel(place)
  }

  /** Continue from a saved game. */
  async load(slot: string): Promise<boolean> {
    const { game } = this
    const meta = game.saves.list().find((s) => s.slot === slot)
    if (!meta) return false
    const mine = await this.leave(String(meta.summary.place ?? ''))
    // The first pass finds out where the player is, the second puts everything on ground that exists by then.
    game.saves.load(slot)
    const e = this.player
    if (e === undefined) throw new Error(`The saved game "${slot}" has no player in it.`)
    const { x, z } = game.world.need(e, Transform).position
    await this.doors.learn(x, z)
    await this.land.load(x, z, 48)
    if (mine !== this.turn) return false
    game.saves.load(slot)
    this.followPlayer(game.world.get(e, Motor)?.yaw ?? 0)
    this.sky.jump()
    if (!(await this.show(mine))) return false
    this.resume()
    return true
  }

  /** Put the loading screen up and stop the world. Returns the number of this visit. */
  private async leave(place: string): Promise<number> {
    const { game } = this
    const { screens, menus } = game.service('ui')
    const mine = ++this.turn
    this.state = 'loading'
    game.time.pause('kit')
    this.bodies.releaseAll()
    this.folk?.clear()
    menus.loading.place.value = place || this.def.title
    menus.loading.step.value = 'load.land'
    menus.loading.progress.value = 0.55
    if (!screens.isOpen('loading')) {
      screens.closeAll()
      void screens.open('loading')
      // Let it be drawn before the heavy lifting starts.
      if (this.screen) await frames(2)
    }
    return mine
  }

  /** Wait until everything in view is there, then take the loading screen away. False if the player went elsewhere meanwhile. */
  private async show(mine: number): Promise<boolean> {
    const { game } = this
    const { screens, menus } = game.service('ui')
    const step = (name: string, share: number) => {
      menus.loading.step.value = `load.${name}`
      menus.loading.progress.value = share
    }
    if (this.screen) {
      // One tick puts the camera in place, which decides what has to be loaded.
      game.tick(0, { draw: false })
      const watch = setInterval(() => step('land', 0.55 + 0.2 * this.land.progress), 80)
      await this.land.settled()
      clearInterval(watch)
      if (mine !== this.turn) return false
      step('towns', 0.7)
      await game.maybe('towns')?.settled()
      if (mine !== this.turn) return false
      step('plants', 0.78)
      await game.maybe('plants')?.settled()
      if (mine !== this.turn) return false
      step('people', 0.85)
      this.cast.gather()
      await this.settleFolk()
      if (mine !== this.turn) return false
      const me = this.player
      const at = me === undefined ? undefined : game.world.need(me, Transform).position
      await this.soon.prepare([...this.bodies.looks(), ...(at ? this.soon.looksNear(at.x, at.z) : [])])
      if (mine !== this.turn) return false
      step('shaders', 0.92)
      const render = game.service('render')
      await render.warm()
      if (mine !== this.turn) return false
    } else {
      await game.maybe('towns')?.settled()
      this.cast.gather()
      await this.settleFolk()
    }
    step('shaders', 1)
    game.time.resume('kit')
    this.curtain.to(0, 0)
    screens.closeAll()
    return true
  }

  /** Have everyone in place who'd be out at this hour. */
  private async settleFolk() {
    const { here } = this.nearby
    if (!here) return
    await this.nearby.learn(here.x, here.z)
    this.folk?.gather()
  }

  private followPlayer(yaw: number) {
    const camera = this.game.maybe('camera')
    if (!camera) return
    camera.use(camera.follow, { seconds: 0 })
    camera.face(yaw)
    camera.snap()
  }

  private chooseDifficulty() {
    const { menus, settings } = this.game.service('ui')
    const chosen = menus.newGame.difficulty.value
    if (chosen) settings.set('gameplay.difficulty', chosen)
  }

  // --- defeat and victory ---

  private async fall() {
    const { game } = this
    const { menus, screens } = game.service('ui')
    this.state = 'fallen'
    const mine = this.turn
    game.time.slowMo(1.4, 0.25)
    await this.pause(1.7)
    if (mine !== this.turn || this.state !== 'fallen') return
    const story = game.maybe('story')
    const back = story?.checkpoints.current
    menus.death.cause.value = ''
    menus.death.options.value = [
      ...(back && story
        ? [{ id: 'retry', label: 'death.checkpoint', detail: back.place ? story.nameOf(back.place, 'place') : undefined }]
        : []),
      ...(game.saves.list().length ? [{ id: 'load', label: 'death.load' }] : []),
      { id: 'quit', label: 'pause.quit' },
    ]
    void screens.open('death')
  }

  /** The game is in the player's hands. */
  private resume() {
    this.state = 'playing'
    this.game.service('ui').hud.shown.value = true
  }

  private async afterDefeat(choice: string) {
    const { game } = this
    const { screens } = game.service('ui')
    if (choice === 'load') return void screens.open('load')
    if (choice !== 'retry') return this.toTitle()
    this.curtain.to(1, 0.5)
    await this.pause(0.55)
    const story = game.service('story')
    const to = story.checkpoints.current
    if (to) {
      await this.doors.learn(to.x, to.z)
      await this.land.load(to.x, to.z, 40)
    }
    const e = this.player
    // Stand up first: moving a fallen body would leave it lying at the checkpoint.
    if (e !== undefined) game.maybe('combat')?.restore(e)
    story.checkpoints.respawn()
    game.maybe('camera')?.snap()
    screens.closeAll()
    this.resume()
    this.curtain.to(0, 0.8)
  }

  private async finish(name: string) {
    const { game } = this
    const story = game.service('story')
    const mine = this.turn
    this.state = 'over'
    game.service('ui').hud.shown.value = false
    // Let the last scene and the last words finish.
    while (story.busy) {
      await this.pause(0.25)
      if (mine !== this.turn) return
    }
    this.saves.autosave()
    this.curtain.to(1, 1.6)
    await this.pause(1.7)
    if (mine !== this.turn) return
    const { menus, screens, locale } = game.service('ui')
    const quests = story.content.all('quest')
    const done = quests.filter((q) => story.quests.view(q.id)?.state === 'done').length
    menus.victory.title.value = name
    menus.victory.detail.value = this.def.title
    menus.victory.rewards.value = []
    menus.victory.experience.value = null
    menus.victory.lines.value = [
      { label: 'victory.time', value: locale.duration(this.clock.seconds) },
      ...(quests.length ? [{ label: 'ending.quests', value: `${done}/${quests.length}` }] : []),
      { label: 'ending.places', value: `${story.places.found.size}/${story.content.all('place').length}` },
    ]
    void screens.open('victory')
    this.curtain.to(0, 0.8)
  }

  private async rollCredits() {
    const { screens } = this.game.service('ui')
    screens.close('victory')
    await screens.open('credits')
    if (this.state === 'over') await this.toTitle()
  }

  private credits() {
    const people = (this.def.credits ?? []).map((c) => ({ heading: c.heading, names: c.names.map((n) => ({ ...n })) }))
    // The licenses of maps and measurements ask for this.
    const data = [...((this.land.source as LandSource & { credits?: readonly string[] }).credits ?? [])]
    return data.length ? [...people, { heading: 'credits.data', names: data.map((name) => ({ name })) }] : people
  }

  /** Real seconds, counted by the game's own clock so that tests can skip through them. */
  private pause(seconds: number): Promise<void> {
    return new Promise((done) => this.game.realTimeline.after(seconds, done))
  }
}

const frames = async (n: number) => {
  for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r))
}
