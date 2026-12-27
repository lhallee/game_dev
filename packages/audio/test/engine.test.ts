import { Quaternion, Vector3 } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SoundBank } from '../src/engine/bank.ts'
import { impulse, rooms } from '../src/engine/rooms.ts'
import { airCutoff, carry, distanceGain, dopplerPitch, type Ears, place, placement, travelTime } from '../src/engine/space.ts'
import { admit, importance, type VoiceClaim } from '../src/engine/voices.ts'

const ears = (yaw = 0, at = new Vector3()): Ears => ({
  position: at,
  center: at,
  quaternion: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw),
})

describe('space', () => {
  it('places sounds in the direction they come from', () => {
    const p = placement()
    place(ears(), new Vector3(10, 0, 0), carry.normal, 0, p)
    expect(p.x).toBeCloseTo(1, 3)
    // Turned left by a quarter, what was on the right is behind.
    place(ears(Math.PI / 2), new Vector3(10, 0, 0), carry.normal, 0, p)
    expect(p.z).toBeCloseTo(1, 3)
    place(ears(), new Vector3(0, 0, -10), carry.normal, 0, p)
    expect(p.z).toBeCloseTo(-1, 3)
  })

  it('keeps its precision far from the origin', () => {
    const p = placement()
    const far = new Vector3(4_000_000, 20, -3_000_000)
    place(ears(0, far), far.clone().add(new Vector3(3, 0, -4)), carry.normal, 0, p)
    expect(p.distance).toBeCloseTo(5, 6)
    expect(p.x).toBeCloseTo(0.6, 5)
  })

  it('fades with distance, never gets louder, and reaches silence', () => {
    for (const c of Object.values(carry)) {
      if (c.near > 1e6) continue
      expect(distanceGain(c, 0)).toBe(1)
      expect(distanceGain(c, c.far)).toBe(0)
      let last = 1
      for (let d = 0; d <= c.far; d += c.far / 200) {
        const g = distanceGain(c, d)
        expect(g).toBeLessThanOrEqual(last + 1e-9)
        last = g
      }
    }
    expect(distanceGain(carry.huge, 500)).toBeGreaterThan(distanceGain(carry.loud, 500))
  })

  it('dulls distant and hidden sounds', () => {
    expect(airCutoff(10)).toBeGreaterThan(airCutoff(300))
    const [open, hidden] = [placement(), placement()]
    place(ears(), new Vector3(0, 0, -12), carry.normal, 0, open)
    place(ears(), new Vector3(0, 0, -12), carry.normal, 1, hidden)
    expect(hidden.gain).toBeLessThan(open.gain * 0.5)
    expect(hidden.cutoff).toBeLessThan(1000)
    expect(hidden.wet).toBeGreaterThan(open.wet)
  })

  it('bends pitch with motion and delays distant thunder', () => {
    expect(dopplerPitch(-30)).toBeGreaterThan(1)
    expect(dopplerPitch(30)).toBeLessThan(1)
    expect(dopplerPitch(0)).toBe(1)
    expect(travelTime('huge', 3430)).toBeCloseTo(10, 1)
    expect(travelTime('soft', 3430)).toBe(0)
    expect(travelTime('huge', 20)).toBe(0)
  })
})

describe('voices', () => {
  const v = (o: Partial<VoiceClaim> = {}): VoiceClaim => ({ name: 'a', priority: 4, gain: 1, started: 0, limit: 6, ...o })
  it('replaces the oldest copy at the limit for one name', () => {
    const active = [v({ started: 2 }), v({ started: 1 }), v({ started: 3 })]
    expect(admit(active, v({ limit: 3, started: 4 }), 32)).toEqual({ play: true, steal: 1 })
    expect(admit(active, v({ limit: 3, started: 4, gain: 0.05 }), 32).play).toBe(false)
  })
  it('takes the least important voice when all are busy', () => {
    const active = [v({ name: 'x', priority: 9 }), v({ name: 'y', gain: 0.01 }), v({ name: 'z' })]
    expect(admit(active, v({ name: 'n' }), 3)).toEqual({ play: true, steal: 1 })
    expect(admit(active, v({ name: 'n', priority: 1, gain: 0.001 }), 3)).toEqual({ play: false, steal: -1 })
  })
  it('counts 6 dB as one step of priority', () => {
    expect(importance(v({ gain: 0.5 }))).toBeCloseTo(importance(v({ priority: 3 })))
  })
})

describe('rooms', () => {
  it('echoes for as long as the place suggests', () => {
    const energyAfter = (name: keyof typeof rooms, seconds: number) => {
      const [l] = impulse(name, rooms[name], 16000)
      let after = 0
      let all = 0
      l.forEach((x, i) => {
        all += x * x
        if (i / 16000 > seconds) after += x * x
      })
      return after / all
    }
    expect(energyAfter('cave', 0.5)).toBeGreaterThan(energyAfter('forest', 0.5))
    expect(energyAfter('hall', 0.5)).toBeGreaterThan(energyAfter('room', 0.5))
    expect(energyAfter('room', 0.5)).toBeLessThan(0.01)
  })
  it('is stereo, finite, and unit energy', () => {
    for (const name of Object.keys(rooms) as (keyof typeof rooms)[]) {
      const [l, r] = impulse(name, rooms[name], 16000)
      expect(l.every(Number.isFinite), name).toBe(true)
      let e = 0
      let same = 0
      for (let i = 0; i < l.length; i++) {
        e += (l[i] ** 2 + r[i] ** 2) / 2
        same += l[i] * r[i]
      }
      expect(e, name).toBeGreaterThan(0.9)
      expect(e, name).toBeLessThan(1.1)
      expect(Math.abs(same), `${name} is mono`).toBeLessThan(0.5)
    }
  })
})

describe('recordings', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  /** Just enough of a browser to load files called `good`. */
  const browser = () => {
    class Buffer {
      readonly channels: Float32Array[]
      readonly length: number
      readonly numberOfChannels: number
      readonly sampleRate: number
      constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) {
        this.length = o.length
        this.numberOfChannels = o.numberOfChannels
        this.sampleRate = o.sampleRate
        this.channels = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length))
      }
      getChannelData(i: number) {
        return this.channels[i]
      }
      copyToChannel(x: Float32Array, i: number) {
        this.channels[i].set(x)
      }
    }
    class Context {
      async decodeAudioData() {
        const b = new Buffer({ length: 4000, numberOfChannels: 1, sampleRate: 8000 })
        b.channels[0].forEach((_, i, x) => {
          x[i] = i < 1000 ? 0 : Math.sin(i * 0.3)
        })
        return b
      }
    }
    const fetch = vi.fn(async (url: string) => ({
      ok: url.includes('good'),
      status: 404,
      statusText: 'Not Found',
      arrayBuffer: async () => null,
    }))
    vi.stubGlobal('AudioBuffer', Buffer)
    vi.stubGlobal('OfflineAudioContext', Context)
    vi.stubGlobal('fetch', fetch)
    return { fetch, warn: vi.spyOn(console, 'warn').mockImplementation(() => {}) }
  }
  const bank = () => new SoundBank({ rate: 8000, megabytes: 10, workers: 0 })

  it('replaces a sound, keeping its place in the mix', async () => {
    browser()
    const b = bank()
    b.useFiles('hit/wood', ['good-1.ogg', 'good-2.ogg'])
    const def = b.find('hit/wood')
    expect(def).toMatchObject({ name: 'hit/wood', loudness: 'normal', variations: 2 })
    // The eighth of a second of silence at its start is gone.
    expect((await b.wait(def!))?.length).toBeLessThan(3100)
    expect(b.find('ship/horn')).toBeUndefined()
    b.useFiles('ship/horn', ['good-3.ogg'], { loudness: 'huge' })
    expect(b.find('ship/horn')?.loudness).toBe('huge')
  })

  it('uses the files that exist, and the synthesized sound when none do', async () => {
    const { fetch, warn } = browser()
    const b = bank()
    b.useFiles('ui/confirm', ['gone.ogg', 'good.ogg'])
    expect((await b.wait(b.find('ui/confirm')!))?.length).toBeLessThan(3100)
    b.useFiles('ui/back', ['gone.ogg'])
    const made = await b.wait(b.find('ui/back')!)
    expect(made?.length).toBeGreaterThan(0)
    expect(b.find('ui/back')?.layers.length).toBeGreaterThan(0)
    const [asked, warned] = [fetch.mock.calls.length, warn.mock.calls.length]
    for (let i = 0; i < 5; i++) {
      b.take(b.find('ui/confirm')!)
      b.take(b.find('ui/back')!)
      await new Promise((r) => setTimeout(r, 8))
    }
    expect([fetch.mock.calls.length, warn.mock.calls.length]).toEqual([asked, warned])
  })
})
