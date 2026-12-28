import { type Game, hypot, Order, Player, Transform, tune } from '@gf/core'
import type { ColorDirector, ColorScript } from '@gf/render'
import { Clock } from '@gf/story'
import {
  addHours,
  anomalyAt,
  applySky,
  applyWeather,
  Climate,
  type Era,
  type GameDate,
  Weather,
  type WeatherKind,
  type WeatherState,
} from '@gf/world'
import { Vector3 } from 'three'
import { Every } from './bind/live.ts'

export const skyTuning = tune('kit.sky', {
  /** Seconds for the weather to change when the story says so. */
  change: 9,
  /** Real minutes in a day where the story has no clock of its own. */
  day: 40,
  /** Meters traveled, and meters climbed, before the climate is looked up again. */
  region: 6000,
  climb: 120,
})

export interface SkyOptions {
  /** The story's first day. With real land, the sun, moon, stars, and seasons follow it. */
  date?: GameDate
  /** Hour to begin at. */
  hour?: number
  /**
   * 'climate' is the weather this place would really have, hour by hour. Needs
   * real land. A name holds that weather until the story changes it.
   */
  weather?: 'climate' | WeatherKind
  /** Meters of snow on the ground, whatever the weather. */
  snow?: number
  seed?: number
  /** Beats the story can switch between with `color`, and 'calm' when it asks for nothing. */
  colors?: ColorScript
}

const base = {
  temperature: 12,
  cloud: 0.2,
  rain: 0,
  snowfall: 0,
  wind: { speed: 3, toward: 60, gust: 0.35 },
  fog: 0,
  thunder: 0,
  wetness: 0,
  snowDepth: 0,
}
/** What each named kind of weather looks like, where no climate says otherwise. */
export const weathers: Record<WeatherKind, WeatherState> = {
  clear: { ...base, kind: 'clear', cloud: 0.06, wind: { speed: 2.2, toward: 60, gust: 0.3 } },
  fair: { ...base, kind: 'fair', cloud: 0.34 },
  overcast: { ...base, kind: 'overcast', cloud: 0.94, wind: { speed: 4.5, toward: 60, gust: 0.4 } },
  fog: { ...base, kind: 'fog', cloud: 0.55, fog: 0.75, wind: { speed: 0.8, toward: 60, gust: 0.1 }, wetness: 0.25 },
  drizzle: { ...base, kind: 'drizzle', cloud: 0.9, rain: 0.6, fog: 0.2, wetness: 0.6 },
  rain: { ...base, kind: 'rain', cloud: 0.97, rain: 4.5, fog: 0.12, wetness: 0.95, wind: { speed: 6, toward: 60, gust: 0.5 } },
  storm: { ...base, kind: 'storm', cloud: 1, rain: 13, fog: 0.15, thunder: 0.85, wetness: 1, wind: { speed: 14, toward: 60, gust: 0.8 } },
  sleet: {
    ...base,
    kind: 'sleet',
    temperature: 1,
    cloud: 0.96,
    rain: 1.6,
    snowfall: 1.2,
    wetness: 0.7,
    snowDepth: 0.02,
    wind: { speed: 7, toward: 60, gust: 0.5 },
  },
  snow: {
    ...base,
    kind: 'snow',
    temperature: -3,
    cloud: 0.88,
    snowfall: 1.6,
    snowDepth: 0.16,
    wind: { speed: 2.4, toward: 60, gust: 0.3 },
  },
  blizzard: {
    ...base,
    kind: 'blizzard',
    temperature: -9,
    cloud: 1,
    snowfall: 7,
    fog: 0.4,
    snowDepth: 0.35,
    wind: { speed: 16, toward: 60, gust: 0.75 },
  },
}
const isKind = (name: string): name is WeatherKind => name in weathers
/** What the story's clock calls the weather before anyone has said anything about it. */
const UNSAID = new Clock().weather

/** Day and night, weather, and the color of the moment, all following the story's clock. */
export class Sky {
  /** The weather right now. Read-only for games; change it with `story.clock.setWeather` or `set`. */
  readonly now: WeatherState = structuredClone(weathers.fair)
  /** Meters of snow that lie even on a clear day. A climate or a snowstorm can only add to it. */
  snow: number
  private readonly game: Game
  private readonly o: SkyOptions
  private readonly climate: Climate | null
  /** The weather as it is around here. */
  private local: { x: number; z: number; weather: Weather } | null = null
  private readonly colors: ColorDirector | null = null
  /** Held weather, or null to follow the climate. */
  private held: WeatherKind | null = null
  private readonly from: WeatherState = structuredClone(weathers.fair)
  private blend = 1
  private readonly often = new Every(0.5)
  private readonly at = new Vector3()
  private hourAlone: number
  private jumped = true

  static async create(game: Game, o: SkyOptions = {}): Promise<Sky> {
    if (o.weather !== 'climate') return new Sky(game, o, null)
    const frame = game.maybe('land')?.source.frame
    if (!frame || !o.date)
      throw new Error(
        "weather: 'climate' needs real land and a date. Use earthSource and set world.date, or name a kind of weather such as 'fair'.",
      )
    return new Sky(game, o, await Climate.load())
  }

  private constructor(game: Game, o: SkyOptions, climate: Climate | null) {
    this.game = game
    this.o = o
    this.climate = climate
    this.hourAlone = o.hour ?? 9
    this.snow = o.snow ?? 0
    this.held = this.opening()
    const render = game.maybe('render')
    if (render && o.colors) this.colors = render.playColorScript(o.colors)

    game.events.on('story:mood', ({ color }) => this.mood(color ?? 'calm', 5))
    game.events.on('game:load', () => {
      this.word = game.maybe('story')?.clock.weather ?? UNSAID
      this.jump()
    })
    // The story's clock saves what the weather was called. This saves whether it was being held.
    game.saves.register({
      key: 'kit.sky',
      version: 1,
      save: () => ({ held: this.held, snow: this.snow }),
      load: (d: { held: WeatherKind | null; snow?: number }) => {
        this.held = d.held
        this.snow = d.snow ?? o.snow ?? 0
      },
      reset: () => {
        this.held = this.opening()
        this.snow = o.snow ?? 0
        this.word = UNSAID
        this.jump()
      },
    })
    game.system('update', Order.update.world + 5, 'kit:sky', (dt) => this.update(dt))
  }

  /** The weather a new game begins with, or null for whatever the climate brings. */
  private opening(): WeatherKind | null {
    const { weather } = this.o
    const asked = this.game.maybe('story')?.content.all('campaign')[0]?.begin?.weather
    if (asked && isKind(asked)) return asked
    return weather === 'climate' ? null : (weather ?? 'fair')
  }

  /** Where the weather is worked out for: wherever the player was a moment ago. */
  get place(): { readonly x: number; readonly z: number } {
    return this.at
  }
  get hour(): number {
    return this.game.maybe('story')?.clock.hour ?? this.hourAlone
  }
  /** Where the calendar stands: the first day plus however long the story has run. */
  get date(): GameDate | null {
    const { date } = this.o
    if (!date) return null
    const story = this.game.maybe('story')
    const days = story ? story.clock.day - 1 : 0
    return addHours({ ...date, hour: 0 }, days * 24 + this.hour)
  }

  /** Hold one kind of weather. Null goes back to the climate, or to fair weather without one. */
  set(kind: WeatherKind | null, seconds = skyTuning.change) {
    if (kind === null && !this.climate) kind = 'fair'
    if (this.held === kind && this.blend >= 1) return
    Object.assign(this.from, structuredClone(this.now))
    this.held = kind
    this.blend = seconds > 0 ? 0 : 1
    this.seconds = Math.max(0.001, seconds)
    this.jumped ||= seconds <= 0
  }
  private seconds = 1

  /** Move the picture to a beat of the color script. Beats the script doesn't have are ignored. */
  mood(beat: string, seconds: number) {
    if (this.colors && beat in this.colors.script) this.colors.goTo(beat, seconds)
  }

  /** Time or place changed abruptly: show the new sky at once. */
  jump() {
    this.jumped = true
    this.blend = 1
  }

  private goal(): WeatherState {
    const { date } = this
    const real = date && this.forecast()?.at(date)
    const sky = this.held ? weathers[this.held] : real || weathers.fair
    const lying = Math.max(real ? real.snowDepth : 0, this.snow)
    // A story can clear the sky within the hour, but not the snow off the ground, or the cold out of the air.
    const air = real ? real.temperature : Math.min(sky.temperature, lying > 0 ? -2 : 99)
    return {
      ...sky,
      temperature: sky.snowfall > 0 ? Math.min(air, sky.temperature) : sky.rain > 0 ? Math.max(air, 1) : air,
      snowDepth: Math.max(sky.snowDepth, lying),
    }
  }

  /**
   * The real climate where the player is, in the year of the land. It's worked
   * out again after a long way or a climb, since a journey can begin in snow
   * and end among palms.
   */
  private forecast(): Weather | null {
    const { climate, at } = this
    const land = this.game.maybe('land')
    const frame = land?.source.frame
    if (!climate || !frame) return null
    const ground = land.heightAt(at.x, at.z)
    const { local } = this
    const far = local ? hypot(at.x - local.x, at.z - local.z) : Number.POSITIVE_INFINITY
    const climbed = local && Number.isFinite(ground) ? Math.abs(ground - local.weather.elevation) : 0
    if (local && far < skyTuning.region && climbed < skyTuning.climb) return local.weather
    const { lat, lon } = frame.toGeo(at.x, at.z)
    const { era } = land.source as { era?: Era }
    const weather = new Weather({
      climate,
      lat,
      lon,
      elevation: Number.isFinite(ground) ? ground : climate.groundAt(lat, lon),
      anomaly: era && anomalyAt(era, lat, lon),
      seed: this.o.seed,
    })
    if (local && !this.jumped && this.blend >= 1) {
      Object.assign(this.from, structuredClone(this.now))
      this.blend = 0
      this.seconds = skyTuning.change
    }
    this.local = { x: at.x, z: at.z, weather }
    return weather
  }

  private update(dt: number) {
    const { game, now } = this
    const clock = game.maybe('story')?.clock
    if (!clock) this.hourAlone = (this.hourAlone + (dt * 24) / (skyTuning.day * 60)) % 24
    else if (clock.weather !== this.word) {
      // The story has decided on some weather. 'climate' hands it back to nature.
      this.word = clock.weather
      if (isKind(this.word)) this.set(this.word)
      else if (this.word === 'climate') this.set(null)
    }

    if (this.blend < 1) this.blend = Math.min(1, this.blend + dt / this.seconds)
    if (!this.jumped && this.blend >= 1 && !this.often.due(dt)) return
    const me = game.world.first(Player, Transform)
    if (me !== undefined) this.at.copy(game.world.need(me, Transform).position)
    const goal = this.goal()
    mix(this.from, goal, this.blend, now)
    // People talk about the weather, and quests can wait for it, so the story has to know.
    if (clock && clock.weather !== goal.kind && (isKind(clock.weather) || clock.weather === 'climate')) {
      this.word = goal.kind
      clock.setWeather(goal.kind)
    }
    const env = game.maybe('render')?.environment
    if (env) {
      const land = game.maybe('land')
      const frame = land?.source.frame
      const { date } = this
      if (frame && date) {
        applySky(env, frame, date, this.at)
        applyWeather(env, now, frame.northAt(this.at.x, this.at.z))
      } else {
        env.setTimeOfDay(this.hour)
        applyWeather(env, now)
      }
      if (this.jumped) env.rebuildSky()
    }
    game.maybe('vfx')?.weather.follow(now, this.jumped ? 0 : 2)
    this.jumped = false
  }
  /** The last thing the story said about the weather, or was told. */
  private word = UNSAID
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
function mix(a: WeatherState, b: WeatherState, t: number, out: WeatherState) {
  const k = t * t * (3 - 2 * t)
  out.kind = k < 0.5 ? a.kind : b.kind
  for (const key of ['temperature', 'cloud', 'rain', 'snowfall', 'fog', 'thunder', 'wetness', 'snowDepth'] as const)
    out[key] = lerp(a[key], b[key], k)
  // Turn the short way around the compass.
  const turn = ((b.wind.toward - a.wind.toward + 540) % 360) - 180
  out.wind = {
    speed: lerp(a.wind.speed, b.wind.speed, k),
    gust: lerp(a.wind.gust, b.wind.gust, k),
    toward: (a.wind.toward + turn * k + 360) % 360,
  }
}
