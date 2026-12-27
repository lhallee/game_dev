import { describe, expect, it } from 'vitest'
import {
  beatsAround,
  type ColorBeat,
  ColorDirector,
  colorScriptStrip,
  defineColorScript,
  type Look,
  mixColors,
  mixLooks,
  resolveBeat,
} from '../src/color-script.ts'
import { Environment } from '../src/environment.ts'
import { styles } from '../src/style.ts'

/** Stands in for the frame pipeline, which needs a GPU. */
const stage = () => {
  const color = () => ({
    value: {
      rgb: [0, 0, 0],
      setRGB(...c: number[]) {
        this.rgb = c
      },
    },
  })
  const grade = Object.fromEntries(
    [
      'contrast',
      'saturation',
      'vibrance',
      'temperature',
      'splitTone',
      'bloomStrength',
      'bloomRadius',
      'bloomThreshold',
      'vignette',
      'grain',
    ].map((k) => [k, { value: -1 }]),
  )
  return {
    environment: new Environment(),
    style: styles.painterly,
    pipeline: { grade: { ...grade, shadows: color(), highlights: color() } } as any,
  }
}
const script = defineColorScript({
  calm: { at: 0 },
  storm: { at: 10, sky: '#808080', fog: { density: 0.01 }, clouds: { cover: 1 }, grade: { saturation: 0.5, bloom: { strength: 1 } } },
  ambush: { light: '#ff0000', weather: { wind: 20 } },
})

describe('color script', () => {
  it('fades, then leaves everything alone', () => {
    const s = stage()
    const d = new ColorDirector(s, script)
    const before = s.environment.clouds.cover
    d.goTo('storm', 4)
    d._update(2)
    expect(s.environment.clouds.cover).toBeGreaterThan(before)
    expect(s.environment.clouds.cover).toBeLessThan(1)
    d._update(2)
    expect(s.environment.clouds.cover).toBe(1)
    expect(s.pipeline.grade.saturation.value).toBe(0.5)
    expect(s.pipeline.grade.bloomStrength.value).toBe(1)
    s.environment.clouds.cover = 0.3
    d._update(1)
    expect(s.environment.clouds.cover).toBe(0.3)
  })
  it('starts a new fade from wherever the last one got to', () => {
    const s = stage()
    const d = new ColorDirector(s, script)
    d.goTo('storm', 4)
    d._update(2)
    const mid = s.environment.clouds.cover
    d.goTo('ambush', 4)
    d._update(0.0001)
    expect(s.environment.clouds.cover).toBeCloseTo(mid, 3)
  })
  it('cuts at once, and resets to the scene it found', () => {
    const s = stage()
    const d = new ColorDirector(s, script)
    const { density } = s.environment.fog
    const wind = s.environment.wind.speed
    d.goTo('ambush')
    expect(s.environment.wind.speed).toBe(20)
    expect(s.environment.lightTint.toArray()).toEqual([1, 0, 0])
    expect(s.environment.fog.density).toBeCloseTo(density, 9)
    d.reset()
    expect(s.environment.wind.speed).toBe(wind)
    expect(s.environment.lightTint.toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 1, 1])
  })
  it('follows a position that the game supplies', () => {
    const s = stage()
    const d = new ColorDirector(s, script)
    let chapter = 0
    d.follow(() => chapter, { seconds: 0 })
    const calm = s.environment.clouds.cover
    chapter = 5
    d._update(0.016)
    expect(s.environment.clouds.cover).toBeCloseTo((calm + 1) / 2, 5)
    chapter = 99
    d._update(0.016)
    expect(s.environment.clouds.cover).toBeCloseTo(1, 5)
  })
  it('keeps up when the art style changes', () => {
    const s = stage()
    const d = new ColorDirector(s, script)
    d.goTo('ambush')
    ;(s as any).style = styles.realistic
    d._update(0.016)
    expect(s.pipeline.grade.saturation.value).toBe(styles.realistic.grade.saturation)
  })
  it('names the beats it has when asked for one it does not', () => {
    expect(() => new ColorDirector(stage(), script).goTo('nope' as any)).toThrow('calm, storm, ambush')
  })
})

describe('beatsAround', () => {
  const day: Record<string, ColorBeat> = { dawn: { at: 6 }, noon: { at: 12 }, night: { at: 22 }, extra: {} }
  it('holds the first and last beat of a script that does not repeat', () => {
    expect(beatsAround(day, 2)).toEqual({ from: 'dawn', to: 'dawn', t: 0 })
    expect(beatsAround(day, 23)).toEqual({ from: 'night', to: 'night', t: 0 })
  })
  it('goes around midnight when it repeats', () => {
    expect(beatsAround(day, 2, 24)).toEqual({ from: 'night', to: 'dawn', t: 0.5 })
    expect(beatsAround(day, 26, 24)?.t).toBe(0.5)
    expect(beatsAround(day, 9, 24)).toEqual({ from: 'dawn', to: 'noon', t: 0.5 })
  })
  it('has nothing to follow without any positions', () => {
    expect(beatsAround({ a: {}, b: {} }, 1)).toBeNull()
  })
})

describe('mixing looks', () => {
  const s = stage()
  const base = (() => {
    let seen: Look | null = null
    const d = new ColorDirector(s, { a: {} })
    seen = (d as any).start
    return seen as Look
  })()
  it('blends fog by ratio', () => {
    const m = mixLooks(resolveBeat({ fog: { density: 0.0001 } }, base), resolveBeat({ fog: { density: 0.01 } }, base), 0.5)
    expect(m.fogDensity).toBeCloseTo(0.001, 4)
  })
  it('moves the sun the short way around', () => {
    const at = (a: number, b: number) =>
      mixLooks(resolveBeat({ sun: { bearing: a, height: 10 } }, base), resolveBeat({ sun: { bearing: b, height: 30 } }, base), 0.5)
    expect(at(350, 20).sunBearing).toBeCloseTo(365, 6)
    expect(at(20, 350).sunBearing).toBeCloseTo(5, 6)
    expect(at(0, 10).sunHeight).toBeCloseTo(20, 6)
  })
  it('puts the sun where a beat says, by angle or by hour', () => {
    const t = stage()
    const d = new ColorDirector(t, {
      left: { sun: { bearing: -90, height: 0 } },
      up: { sun: { bearing: 0, height: 90 } },
      noon: { hour: 12 },
      free: {},
    })
    const near = (v: number[]) => {
      for (const [i, x] of t.environment.sunDirection.toArray().entries()) expect(x).toBeCloseTo(v[i], 5)
    }
    d.goTo('left')
    near([-1, 0, 0])
    d.goTo('up')
    near([0, 1, 0])
    d.goTo('noon')
    const noon = new Environment()
    noon.setTimeOfDay(12)
    near(noon.sunDirection.toArray())
    t.environment.sunDirection.set(0, 0, 1)
    d.goTo('free')
    near([0, 0, 1])
  })
  it('mixes colors without going gray or changing the ends', () => {
    const red: [number, number, number] = [1, 0, 0]
    const blue: [number, number, number] = [0, 0, 1]
    for (const [i, v] of mixColors(red, blue, 0).entries()) expect(v).toBeCloseTo(red[i], 4)
    for (const [i, v] of mixColors(red, blue, 1).entries()) expect(v).toBeCloseTo(blue[i], 4)
    const mid = mixColors(red, blue, 0.5)
    expect(mid[1]).toBeLessThan(Math.min(mid[0], mid[2]))
  })
})

describe('colorScriptStrip', () => {
  it('draws one panel per beat and escapes names', () => {
    const svg = colorScriptStrip({ 'a<b': {}, c: { palette: ['#111111', '#222222', '#333333', '#444444', '#555555'] } })
    expect(svg.match(/data-beat=/g)?.length).toBe(2)
    expect(svg).toContain('a&#60;b')
    expect(svg).toContain('#555555')
  })
})
