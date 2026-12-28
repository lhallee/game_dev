import { clamp, damp, lerp, mod, smoothstep } from '@gf/core'
import * as THREE from 'three/webgpu'
import { Atmosphere, type AtmosphereParams, type RGB, SKY_H, SKY_W } from './sky/atmosphere.ts'
import type { ImageSky } from './sky/image-sky.ts'
import { type N, texture, uniform } from './tsl.ts'

/** Sun illuminance above the atmosphere, in the renderer's light units. */
const SUN_POWER = 5.2
const MOON_POWER = 0.16
/** Light leaving an 18% gray card at clear noon, and the value it should have when it reaches the tone curve. */
const GRAY_NOON = 0.2
const GRAY_TARGET = 0.22
/** How much of the usual adaptation still applies in the dark. */
const NIGHT_ADAPTATION = 0.2
/** Every surface texture must repeat at a length that divides this, so patterns stay put when the origin moves. */
export const ORIGIN_TILE = 4096
const ORIGIN_NOISE = 65536

export interface FogSettings {
  /** Ground fog extinction per meter at `base` height. 0.0004 is light haze, 0.02 is dense fog. */
  density: number
  /** Height over which the fog thins out, in meters. */
  height: number
  /** Altitude of the fog floor, in meters above sea level. */
  base: number
  color: THREE.Color
  /** How far fog leans toward `color` instead of the sky behind it, 0..1. */
  tint: number
  /** Strength of sun shafts. 1 is natural, 2 is dramatic, 0 is none. */
  shafts: number
  /** Fine dust that shows shafts even in clear air, per meter. 0.001 outdoors, 0.02 in a dusty hall. */
  dust: number
}

export interface CloudSettings {
  /** 0 is clear, 1 is overcast. */
  cover: number
  /** How solid clouds look and how dark their undersides get. 1 is fair weather, 2 is a storm. */
  density: number
  /** Cloud base in meters. */
  height: number
  /** Width of a typical cloud in meters. Bigger clouds also grow taller. */
  scale: number
  /** Thin streaks high above, 0..1. */
  cirrus: number
}

/**
 * Everything about the light and air: sun, moon, sky, fog, wind, wetness.
 * One source of truth that materials, effects, and gameplay all read.
 * Set the inputs (`sunDirection`, `fog`, `wind`...) and call `update` each frame.
 */
export class Environment {
  readonly atmosphere: Atmosphere
  /** Unit vectors pointing at the sun and moon. */
  readonly sunDirection = new THREE.Vector3(0.35, 0.62, 0.45).normalize()
  readonly moonDirection = new THREE.Vector3(-0.4, 0.5, -0.3).normalize()
  /** 0 is new, 1 is full. */
  moonPhase = 0.9
  /** Observer height in meters. */
  altitude = 0
  readonly fog: FogSettings = { density: 0.00012, height: 220, base: 0, color: new THREE.Color('#cfd9e6'), tint: 0, shafts: 1, dust: 0.001 }
  readonly clouds: CloudSettings = { cover: 0.42, density: 1, height: 1500, scale: 2600, cirrus: 0.6 }
  /** Direction the wind blows toward, speed in m/s, and gustiness 0..1. */
  readonly wind = { direction: new THREE.Vector2(0.8, 0.6), speed: 4, gust: 0.5 }
  /** Manual exposure on top of the automatic adaptation, in stops. */
  exposureBias = 0
  /** How fully the camera adapts to darkness. 1 makes night as bright as day. */
  adaptation = 0.72
  /** Extra light multiplier for story moments and spells that darken the sky. */
  readonly skyTint = new THREE.Color(1, 1, 1)
  /** The same for the sun or moon alone. */
  readonly lightTint = new THREE.Color(1, 1, 1)
  /**
   * How fast shadows blur with distance, in meters per meter. The real sun
   * gives 0.009. Low sun, haze, and clouds all soften it. Used at high quality.
   */
  sunSoftness = 0.03

  /** Key light color and strength after passing through the air. From the sun by day and the moon by night. */
  readonly keyDirection = new THREE.Vector3(0, 1, 0)
  readonly keyColor = new THREE.Color()
  keyIntensity = 0
  /** Sky light on level ground. */
  readonly ambient = new THREE.Color()
  /** Automatic exposure for the current light level. */
  exposure = 1
  /** 0 in daylight, 1 on a dark night. Vision loses color as this rises. */
  darkness = 0
  /** How bright a gray card in the open looks on screen, as a share of how it looks at noon. Evenings and nights stay dimmer on purpose. */
  brightness = 1
  /** True while the moon is the key light. */
  night = false
  /** Turns a direction in the world into one among the fixed stars. Games with a real place and time set this. */
  readonly starFrame = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.5, 0.4, 0.95)))

  /** The panorama that replaces the built-in sky, if any. Set it with `render.setSky`. */
  image: ImageSky | null = null

  /** Shader inputs. Any material can use these. `eye` is the camera, relative to the render origin. */
  readonly u: Record<
    | 'sunDir'
    | 'moonDir'
    | 'keyDir'
    | 'keyColor'
    | 'ambient'
    | 'sunGlow'
    | 'moonGain'
    | 'skyTint'
    | 'nightGlow'
    | 'starGain'
    | 'fogDensity'
    | 'fogHeight'
    | 'fogBase'
    | 'fogColor'
    | 'fogTint'
    | 'shafts'
    | 'dust'
    | 'haze'
    | 'time'
    | 'wind'
    | 'windOffset'
    | 'wetness'
    | 'snow'
    | 'originTile'
    | 'originNoise'
    | 'cloudCover'
    | 'cloudDensity'
    | 'cloudHeight'
    | 'cloudTile'
    | 'cloudShade'
    | 'overcast'
    | 'cirrus'
    | 'moonPhase'
    | 'moonGlow'
    | 'starPower'
    | 'starFrame'
    | 'fullCircle'
    | 'eye'
    | 'display',
    N
  >
  readonly skyTexture: THREE.DataTexture
  readonly moonTexture: THREE.DataTexture
  readonly skyNode: N
  readonly moonNode: N
  /** Counts sky rebuilds, so image-based lighting knows when to refresh. */
  skyVersion = 0

  private readonly moonAtmosphere: Atmosphere
  private row = 0
  private builtSun = NaN
  private builtAltitude = NaN
  /**
   * How far the wind has blown, in meters. Set it to choose which clouds a
   * scene opens with. The default puts the origin in a wide gap, sunlit through
   * the middle of the day, with tall clouds all around.
   */
  readonly windTravel = new THREE.Vector2(1984, 3980)

  constructor(params: Partial<AtmosphereParams> = {}) {
    this.atmosphere = new Atmosphere(params)
    this.moonAtmosphere = this.atmosphere
    this.skyTexture = skyDataTexture()
    this.moonTexture = skyDataTexture()
    this.skyNode = texture(this.skyTexture)
    this.moonNode = texture(this.moonTexture)
    this.u = {
      sunDir: uniform(this.sunDirection.clone()),
      moonDir: uniform(this.moonDirection.clone()),
      keyDir: uniform(this.keyDirection.clone()),
      keyColor: uniform(new THREE.Color()),
      ambient: uniform(new THREE.Color()),
      sunGlow: uniform(1),
      moonGain: uniform(0),
      skyTint: uniform(new THREE.Color(1, 1, 1)),
      nightGlow: uniform(0),
      starGain: uniform(0),
      fogDensity: uniform(0),
      fogHeight: uniform(200),
      fogBase: uniform(0),
      fogColor: uniform(new THREE.Color()),
      fogTint: uniform(0),
      shafts: uniform(1),
      dust: uniform(0),
      haze: uniform(1),
      time: uniform(0),
      wind: uniform(new THREE.Vector4(1, 0, 4, 0.5)),
      windOffset: uniform(new THREE.Vector2()),
      wetness: uniform(0),
      snow: uniform(0),
      originTile: uniform(new THREE.Vector3()),
      originNoise: uniform(new THREE.Vector3()),
      cloudCover: uniform(0),
      cloudDensity: uniform(1),
      cloudHeight: uniform(1500),
      cloudTile: uniform(16384),
      cloudShade: uniform(0),
      overcast: uniform(0),
      cirrus: uniform(0),
      moonPhase: uniform(1),
      moonGlow: uniform(1),
      starPower: uniform(0.05),
      starFrame: uniform(this.starFrame),
      fullCircle: uniform(0),
      eye: uniform(new THREE.Vector3()),
      /** Undoes the automatic exposure. A glow times this looks the same on screen at noon and at midnight. */
      display: uniform(1),
    }
    this.rebuildSky()
    this.derive()
  }

  /** Simple clock for scenes without a real place and date: noon is highest, the sun rises in +X. */
  setTimeOfDay(hour: number, latitudeTilt = 0.75) {
    const at = sunAndMoonAt(hour, latitudeTilt)
    this.sunDirection.copy(at.sun)
    this.moonDirection.copy(at.moon)
  }

  setWeather(w: { wetness?: number; snow?: number }) {
    if (w.wetness !== undefined) this.u.wetness.value = clamp(w.wetness, 0, 1)
    if (w.snow !== undefined) this.u.snow.value = clamp(w.snow, 0, 1)
  }

  /** @internal The whole sky changed at once, so the light it casts has to follow in the same frame. */
  _jumped = false
  /** Rebuild the whole sky now. Use after a jump in time; normal play spreads the work out. */
  rebuildSky() {
    this._jumped = true
    if (this.image) {
      this.buildFromImage(this.image)
      return
    }
    this.atmosphere.buildSky(this.sunDirection.y, this.altitude / 1000)
    upload(this.skyTexture, this.atmosphere.sky)
    this.builtSun = this.sunDirection.y
    this.builtAltitude = this.altitude
    this.row = 0
    if (this.sunDirection.y < 0.05) this.buildMoon()
    this.skyVersion++
  }

  update(dt: number, origin: THREE.Vector3) {
    // Refresh the sky table a few rows per frame while the sun moves.
    const moved =
      !this.image && (Math.abs(this.sunDirection.y - this.builtSun) > 0.0008 || Math.abs(this.altitude - this.builtAltitude) > 60)
    if (this.row > 0 || moved) {
      const to = Math.min(SKY_H, this.row + 6)
      if (this.row === 0) {
        this.builtSun = this.sunDirection.y
        this.builtAltitude = this.altitude
      }
      this.atmosphere.buildSky(this.builtSun, this.builtAltitude / 1000, this.row, to)
      this.row = to
      if (to === SKY_H) {
        upload(this.skyTexture, this.atmosphere.sky)
        if (this.builtSun < 0.05) this.buildMoon()
        this.row = 0
        this.skyVersion++
      }
    }
    this.derive()

    const u = this.u
    u.time.value += dt
    const w = this.wind
    const len = w.direction.length() || 1
    // Accumulate travel instead of multiplying time by speed, so changing speed never makes foliage jump.
    this.windTravel.x += (w.direction.x / len) * w.speed * dt
    this.windTravel.y += (w.direction.y / len) * w.speed * dt
    u.wind.value.set(w.direction.x / len, w.direction.y / len, damp(u.wind.value.z, w.speed, 1.5, dt), w.gust)
    u.windOffset.value.set(mod(this.windTravel.x, ORIGIN_NOISE), mod(this.windTravel.y, ORIGIN_NOISE))
    u.originTile.value.set(mod(origin.x, ORIGIN_TILE), 0, mod(origin.z, ORIGIN_TILE))
    u.originNoise.value.set(mod(origin.x, ORIGIN_NOISE), 0, mod(origin.z, ORIGIN_NOISE))
  }

  /** Changes when the light from the sky has changed enough to matter. */
  lookKey(): string {
    const q = (x: number, step: number) => Math.round(x / step)
    const c = this.clouds
    const t = this.skyTint
    return [this.skyVersion, q(c.cover, 0.05), q(c.density, 0.2), q(c.cirrus, 0.2), q(t.r, 0.05), q(t.g, 0.05), q(t.b, 0.05)].join()
  }

  /** Take the sun, ambient light, and fog colors from a panorama. */
  private buildFromImage(image: ImageSky) {
    const { brightness } = image.options
    const table = this.atmosphere.sky
    image.sunDirection(this.sunDirection)
    image.gain = 1
    image._fillTable(table, this.sunDirection)
    if (brightness !== null) {
      const sky = this.atmosphere.skyIrradiance()
      const sun = image.sun?.light ?? [0, 0, 0]
      const card = (0.18 / Math.PI) * (lum(sky) + lum(sun) * Math.max(0.25, this.sunDirection.y) * 0.85)
      image.gain = (GRAY_NOON * brightness) / Math.max(1e-9, card)
      image._fillTable(table, this.sunDirection)
    }
    image._update()
    upload(this.skyTexture, table)
    this.builtSun = this.sunDirection.y
    this.row = 0
    this.skyVersion++
  }

  /** Light from the sun, moon, and stars through clear air. Returns how strong the moonlight is. */
  private lightFromSky(): number {
    const sunY = this.sunDirection.y
    const h = Math.max(0.01, this.altitude / 1000)
    const t = this.atmosphere.transmittance(h, sunY)
    const day = smoothstep(-0.07, 0.02, sunY)
    this.night = sunY < -0.075
    const moonUp = smoothstep(-0.02, 0.12, this.moonDirection.y)
    const moonlight = MOON_POWER * lerp(0.25, 1, this.moonPhase) * moonUp * (1 - smoothstep(-0.16, -0.075, sunY))

    const sky = this.atmosphere.skyIrradiance()
    const moonAmbient = 0.085 * moonlight
    const starlight = 0.004
    this.ambient.setRGB(
      sky[0] * SUN_POWER + moonAmbient * 0.62 + starlight * 0.7,
      sky[1] * SUN_POWER + moonAmbient * 0.86 + starlight * 0.85,
      sky[2] * SUN_POWER + moonAmbient * 1.5 + starlight * 1.3,
    )
    if (this.night) {
      this.keyDirection.copy(this.moonDirection)
      this.keyColor.setRGB(0.66, 0.8, 1)
      this.keyIntensity = moonlight
    } else {
      this.keyDirection.copy(this.sunDirection)
      if (this.keyDirection.y < 0.02) this.keyDirection.setY(0.02).normalize()
      this.setKey(t, SUN_POWER * day)
    }
    return moonlight
  }

  private setKey(c: RGB, gain: number) {
    const m = Math.max(c[0], c[1], c[2], 1e-5)
    this.keyColor.setRGB(c[0] / m, c[1] / m, c[2] / m)
    this.keyIntensity = m * gain
  }

  private derive() {
    const { image } = this
    const sunY = this.sunDirection.y
    let moonlight = 0
    if (image) {
      const sky = this.atmosphere.skyIrradiance()
      this.ambient.setRGB(sky[0], sky[1], sky[2])
      this.keyDirection.copy(this.sunDirection)
      if (this.keyDirection.y < 0.02) this.keyDirection.setY(0.02).normalize()
      this.setKey(image.sun?.light ?? [0, 0, 0], image.sun ? image.gain : 0)
      this.night = false
    } else moonlight = this.lightFromSky()
    // A closed cloud layer turns sunlight and blue sky into even, gray light. A storm lets less through.
    const overcast = image ? 0 : smoothstep(0.6, 0.92, this.clouds.cover)
    const storm = overcast * clamp((this.clouds.density - 1) / 1.4, 0, 1)
    const onTop = this.keyIntensity * Math.max(0, this.keyDirection.y)
    const gray = (luminance(this.ambient) * 0.75 + onTop * 0.2) * lerp(1, 0.3, storm)
    this.ambient.lerp(tmp.setRGB(gray * 0.97, gray, gray * 1.05), overcast)
    this.keyIntensity *= lerp(1, 0.1, overcast)
    this.keyColor.multiply(this.skyTint).multiply(this.lightTint)
    this.ambient.multiply(this.skyTint)

    // Expose for a mid-gray surface in this light, but only part of the way, so evening is dimmer than noon.
    // Past a few stops the eye gives up and night stays dark.
    const key = this.keyIntensity * Math.max(0.25, this.keyDirection.y) * 0.85
    const card = (0.18 / Math.PI) * (luminance(this.ambient) + key)
    const stops = Math.log2(GRAY_NOON / Math.max(1e-6, card))
    const adapted = this.adaptation * (Math.min(stops, 3) + Math.max(0, stops - 3) * NIGHT_ADAPTATION)
    this.exposure = (GRAY_TARGET / GRAY_NOON) * 2 ** (Math.min(adapted, 6) + this.exposureBias)
    this.darkness = smoothstep(3, 4.6, stops)
    this.brightness = 2 ** (Math.min(adapted, 6) + this.exposureBias - stops)

    const u = this.u
    u.display.value = 2 ** this.exposureBias / this.exposure
    u.sunDir.value.copy(this.sunDirection)
    u.moonDir.value.copy(this.moonDirection)
    u.keyDir.value.copy(this.keyDirection)
    u.keyColor.value.copy(this.keyColor).multiplyScalar(this.keyIntensity)
    u.ambient.value.copy(this.ambient)
    u.sunGlow.value = image ? 1 : SUN_POWER
    u.fullCircle.value = image ? 1 : 0
    u.moonGain.value = moonlight * 0.9
    u.skyTint.value.copy(this.skyTint)
    u.nightGlow.value = image ? 0 : 1 - smoothstep(-0.2, 0, sunY)
    u.starGain.value = image ? 0 : 1 - smoothstep(-0.22, -0.06, sunY)
    u.fogDensity.value = this.fog.density
    u.fogHeight.value = Math.max(1, this.fog.height)
    u.fogBase.value = this.fog.base
    u.fogColor.value.copy(this.fog.color)
    u.fogTint.value = this.fog.tint
    u.shafts.value = this.fog.shafts
    u.dust.value = this.fog.dust
    u.haze.value = this.atmosphere.params.turbidity
    u.cloudCover.value = this.clouds.cover
    u.cloudDensity.value = this.clouds.density
    u.cloudHeight.value = this.clouds.height
    // A power of two, so the pattern still lines up after the origin moves.
    u.cloudTile.value = 2 ** Math.round(Math.log2(Math.max(200, this.clouds.scale) * 6.3))
    u.cloudShade.value = image ? 0 : 0.78 * (1 - overcast) * Math.min(1, this.clouds.density)
    u.overcast.value = overcast
    u.cirrus.value = this.clouds.cirrus
    u.moonPhase.value = this.moonPhase
  }

  private buildMoon() {
    this.moonAtmosphere.buildSky(Math.max(0.05, this.moonDirection.y), this.altitude / 1000)
    upload(this.moonTexture, this.moonAtmosphere.sky)
    // The moon table borrows the same buffer; restore the sun's so ambient light stays right.
    this.atmosphere.buildSky(this.builtSun, this.builtAltitude / 1000)
  }
}

/** Where the sun and moon stand at an hour, for a simple sky without a real place or date. */
export function sunAndMoonAt(hour: number, latitudeTilt = 0.75): { sun: THREE.Vector3; moon: THREE.Vector3 } {
  const a = ((hour - 6) / 12) * Math.PI
  const sun = new THREE.Vector3(Math.cos(a), Math.sin(a) * latitudeTilt, Math.sin(a) * Math.sqrt(1 - latitudeTilt ** 2) + 1e-4).normalize()
  const moon = sun.clone().negate()
  moon.y = Math.abs(moon.y) * 0.8 + 0.15
  return { sun, moon: moon.normalize() }
}

const tmp = new THREE.Color()
const luminance = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
const lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

function skyDataTexture(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint16Array(SKY_W * SKY_H * 4), SKY_W, SKY_H, THREE.RGBAFormat, THREE.HalfFloatType)
  t.magFilter = t.minFilter = THREE.LinearFilter
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping
  t.colorSpace = THREE.LinearSRGBColorSpace
  t.generateMipmaps = false
  t.needsUpdate = true
  return t
}

function upload(tex: THREE.DataTexture, src: Float32Array) {
  const dst = tex.image.data as unknown as Uint16Array
  for (let i = 0; i < src.length; i++) dst[i] = THREE.DataUtils.toHalfFloat(src[i])
  tex.needsUpdate = true
}
