import { clamp, damp, lerp, mod, smoothstep } from '@gf/core'
import * as THREE from 'three/webgpu'
import { Atmosphere, type AtmosphereParams, SKY_H, SKY_W } from './sky/atmosphere.ts'
import { type N, texture, uniform } from './tsl.ts'

/** Sun illuminance above the atmosphere, in the renderer's light units. */
const SUN_POWER = 5.2
const MOON_POWER = 0.16
/** Light leaving an 18% gray card at clear noon, and the value it should have when it reaches the tone curve. */
const GRAY_NOON = 0.2
const GRAY_TARGET = 0.22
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
}

export interface CloudSettings {
  /** 0 is clear, 1 is overcast. */
  cover: number
  density: number
  /** Cloud base in meters. */
  height: number
  /** Feature size in meters. */
  scale: number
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
  readonly fog: FogSettings = { density: 0.00012, height: 220, base: 0, color: new THREE.Color('#cfd9e6'), tint: 0 }
  readonly clouds: CloudSettings = { cover: 0.42, density: 1, height: 1500, scale: 2600 }
  /** Direction the wind blows toward, speed in m/s, and gustiness 0..1. */
  readonly wind = { direction: new THREE.Vector2(0.8, 0.6), speed: 4, gust: 0.5 }
  /** Manual exposure on top of the automatic adaptation, in stops. */
  exposureBias = 0
  /** How fully the camera adapts to darkness. 1 makes night as bright as day. */
  adaptation = 0.72
  /** Extra light multiplier for story moments and spells that darken the sky. */
  readonly skyTint = new THREE.Color(1, 1, 1)

  /** Key light color and strength after passing through the air. From the sun by day and the moon by night. */
  readonly keyDirection = new THREE.Vector3(0, 1, 0)
  readonly keyColor = new THREE.Color()
  keyIntensity = 0
  /** Sky light on level ground. */
  readonly ambient = new THREE.Color()
  /** Automatic exposure for the current light level. */
  exposure = 1
  /** True while the moon is the key light. */
  night = false

  /** Shader inputs. Any material can use these. */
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
    | 'cloudScale'
    | 'moonPhase',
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
  private readonly windPhase = new THREE.Vector2()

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
      cloudScale: uniform(2600),
      moonPhase: uniform(1),
    }
    this.rebuildSky()
    this.derive()
  }

  /** Simple clock for scenes without a real place and date: noon is highest, the sun rises in +X. */
  setTimeOfDay(hour: number, latitudeTilt = 0.75) {
    const a = ((hour - 6) / 12) * Math.PI
    this.sunDirection.set(Math.cos(a), Math.sin(a) * latitudeTilt, Math.sin(a) * Math.sqrt(1 - latitudeTilt ** 2) + 1e-4).normalize()
    this.moonDirection.copy(this.sunDirection).negate()
    this.moonDirection.y = Math.abs(this.moonDirection.y) * 0.8 + 0.15
    this.moonDirection.normalize()
  }

  setWeather(w: { wetness?: number; snow?: number }) {
    if (w.wetness !== undefined) this.u.wetness.value = clamp(w.wetness, 0, 1)
    if (w.snow !== undefined) this.u.snow.value = clamp(w.snow, 0, 1)
  }

  /** Rebuild the whole sky now. Use after a jump in time; normal play spreads the work out. */
  rebuildSky() {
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
    const moved = Math.abs(this.sunDirection.y - this.builtSun) > 0.0008 || Math.abs(this.altitude - this.builtAltitude) > 60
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
    this.windPhase.x += (w.direction.x / len) * w.speed * dt
    this.windPhase.y += (w.direction.y / len) * w.speed * dt
    u.wind.value.set(w.direction.x / len, w.direction.y / len, damp(u.wind.value.z, w.speed, 1.5, dt), w.gust)
    u.windOffset.value.set(mod(this.windPhase.x, ORIGIN_NOISE), mod(this.windPhase.y, ORIGIN_NOISE))
    u.originTile.value.set(mod(origin.x, ORIGIN_TILE), 0, mod(origin.z, ORIGIN_TILE))
    u.originNoise.value.set(mod(origin.x, ORIGIN_NOISE), 0, mod(origin.z, ORIGIN_NOISE))
  }

  private derive() {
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
      const m = Math.max(t[0], t[1], t[2], 1e-5)
      this.keyColor.setRGB(t[0] / m, t[1] / m, t[2] / m)
      this.keyIntensity = SUN_POWER * m * day
    }
    const overcast = smoothstep(0.55, 1, this.clouds.cover)
    this.keyIntensity *= lerp(1, 0.14, overcast)
    this.keyColor.multiply(this.skyTint)
    this.ambient.multiply(this.skyTint)

    // Expose for a mid-gray surface in this light, but only part of the way, so night still reads as night.
    const lum = 0.2126 * this.ambient.r + 0.7152 * this.ambient.g + 0.0722 * this.ambient.b
    const key = this.keyIntensity * Math.max(0.25, this.keyDirection.y) * 0.85
    const gray = (0.18 / Math.PI) * (lum + key)
    this.exposure = Math.min(60, (GRAY_TARGET / GRAY_NOON) * (GRAY_NOON / Math.max(1e-6, gray)) ** this.adaptation) * 2 ** this.exposureBias

    const u = this.u
    u.sunDir.value.copy(this.sunDirection)
    u.moonDir.value.copy(this.moonDirection)
    u.keyDir.value.copy(this.keyDirection)
    u.keyColor.value.copy(this.keyColor).multiplyScalar(this.keyIntensity)
    u.ambient.value.copy(this.ambient)
    u.sunGlow.value = SUN_POWER
    u.moonGain.value = moonlight * 0.9
    u.skyTint.value.copy(this.skyTint)
    u.nightGlow.value = 1 - smoothstep(-0.2, 0, sunY)
    u.starGain.value = 1 - smoothstep(-0.22, -0.06, sunY)
    u.fogDensity.value = this.fog.density
    u.fogHeight.value = Math.max(1, this.fog.height)
    u.fogBase.value = this.fog.base
    u.fogColor.value.copy(this.fog.color)
    u.fogTint.value = this.fog.tint
    u.haze.value = this.atmosphere.params.turbidity
    u.cloudCover.value = this.clouds.cover
    u.cloudDensity.value = this.clouds.density
    u.cloudHeight.value = this.clouds.height
    u.cloudScale.value = this.clouds.scale
    u.moonPhase.value = this.moonPhase
  }

  private buildMoon() {
    this.moonAtmosphere.buildSky(Math.max(0.05, this.moonDirection.y), this.altitude / 1000)
    upload(this.moonTexture, this.moonAtmosphere.sky)
    // The moon table borrows the same buffer; restore the sun's so ambient light stays right.
    this.atmosphere.buildSky(this.builtSun, this.builtAltitude / 1000)
  }
}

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
