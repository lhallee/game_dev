import { defineSurface } from '@gf/procgen'
import { dot, float, max, mix, type N, saturate, smoothstep, sqrt, step, vec2 } from '@gf/render/tsl'

/**
 * Two surfaces made to be seen from far away. The usual ones are drawn for
 * someone standing on them, and stretched over a mountain their cracks and
 * pebbles would look like toys.
 */

/**
 * A rock face with nothing in it that has a recognizable size: slabs that
 * break into smaller slabs, ledges, and gullies cut by rain. It looks right at
 * any scale. U runs along the face and V runs up it.
 */
defineSurface({
  name: 'crag',
  size: 64,
  relief: 13,
  paint: 0.75,
  recipe: (k) => {
    const uv = k.warp(4, 0.035, { octaves: 3, seed: 1 })
    const slabs = k.facets([3, 4], { octaves: 4, gain: 0.52, uv, seed: 2 })
    const gullies = k.noise([7, 2], { octaves: 4, ridged: true, uv, seed: 5 })
    const ledges = smoothstep(0.32, 0.68, k.noise([1, 9], { octaves: 3, gain: 0.55, uv, seed: 8 }))
    const height = saturate(slabs.mul(0.6).add(gullies.mul(0.24)).add(ledges.mul(0.16)))
    const tone = slabs.mul(0.45).add(ledges.mul(0.3)).add(gullies.mul(0.25))
    return {
      height,
      color: k.vary(
        k.ramp(tone, [
          [0.2, '#4c4a4b'],
          [0.45, '#74706c'],
          [0.62, '#948d85'],
          [0.85, '#b5ada1'],
        ]),
        { amount: 0.4, freq: 3 },
      ),
      roughness: float(0.9),
    }
  },
})

/** A round, lumpy shape. */
const bush = (p: N, rnd: N): N => sqrt(saturate(dot(p, p).mul(4.4).oneMinus())).mul(mix(float(0.55), float(1), rnd.x))
const stone = (p: N, rnd: N): N => sqrt(saturate(dot(p, p.mul(vec2(rnd.y.mul(3).add(4), 5))).oneMinus())).mul(0.6)

/** Open country from a little way off: tussocks, thickets of low bushes, bare spots, and stones. */
defineSurface({
  name: 'brush',
  size: 32,
  relief: 1.5,
  paint: 0.6,
  recipe: (k) => {
    const turf = k.noise(22, { octaves: 4, gain: 0.6, seed: 1 })
    const thick = k.patches(3, 0.42, { octaves: 4, seed: 9, softness: 0.1 })
    const crowns = k.scatter({ freq: 13, layers: 4, seed: 5, scale: [0.35, 1], jitter: 0.24, lift: 0.1, shape: bush })
    const lumps = k.noise(46, { octaves: 2, seed: 12 })
    const inBush = smoothstep(0.12, 0.3, crowns.height.mul(lumps.mul(0.5).add(0.7))).mul(
      smoothstep(0.25, 0.75, thick.add(crowns.id.x.mul(0.35)).sub(0.12)),
    )
    // A few stones, in loose groups.
    const rocks = k.scatter({ freq: 17, layers: 2, seed: 21, scale: [0.12, 0.42], jitter: 0.38, shape: stone })
    const strewn = k.patches(5, 0.22, { octaves: 3, seed: 33, softness: 0.08 })
    const onRock = smoothstep(0.12, 0.3, rocks.height.mul(lumps.mul(0.8).add(0.6)))
      .mul(step(0.45, rocks.id.x))
      .mul(strewn)
      .mul(inBush.oneMinus())
    const dry = k.patches(4, 0.35, { octaves: 4, seed: 15, softness: 0.14 })
    const grass = mix(k.ramp(turf, ['#4f5c2a', '#74803f', '#8f9550']), k.ramp(turf, ['#77703e', '#a09358', '#b8a96c']), dry.mul(0.75))
    const leaf = k.ramp(crowns.height.mul(0.6).add(lumps.mul(0.4)), ['#1f2a16', '#38491f', '#5a6c2d'])
    return {
      height: saturate(max(turf.mul(0.26), max(inBush.mul(crowns.height.mul(0.75).add(lumps.mul(0.25))), onRock.mul(rocks.height)))),
      color: mix(mix(grass, leaf, inBush), k.ramp(turf.mul(0.6).add(rocks.height.mul(0.4)), ['#5f5e55', '#8b877a']), onRock.mul(0.8)),
      roughness: float(0.92),
    }
  },
})
