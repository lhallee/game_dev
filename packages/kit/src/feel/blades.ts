import { defineEffect, type Track } from '@gf/vfx'
import { glints, sparks, streaks } from '@gf/vfx/library/particles'
import { crack, debris, gone, kick, rush, scar, shock } from '@gf/vfx/library/phrases'

/** The blade's path through the air. `params` are measured from the move, so it covers exactly what can be hit, exactly when. */
export const swing = defineEffect({
  id: 'swing',
  about: 'A cut drawn from a move’s own arc and timing.',
  palette: 'steel',
  reach: 2.4,
  seconds: 0.8,
  peak: 0.08,
  frame: 'flight',
  build(fx) {
    const [strike, heavy, radius, roll, turn] = [
      fx.param('strike', 0.06),
      fx.param('heavy', 0),
      fx.param('radius', 2),
      fx.param('roll', 0),
      fx.param('turn', 0),
    ]
    const path = { arc: fx.param('arc', 160), flip: fx.param('flip', 0) > 0, roll, turn, lift: 0.1 }
    const layer = (life: number, more: { radius: number; width: number; rough: number; glow: number; delay?: number }) => {
      const cut = strike / life
      const head: Track = [
        [0, 0.05],
        [cut, 1.02],
        [1, 1.02],
      ]
      const tail: Track = [
        [0, 0],
        [cut * 0.9, 0.04],
        [1, 0.86, 'quadIn'],
      ]
      fx.slash({
        ...path,
        life,
        head,
        tail,
        erode: [
          [0, 0],
          [Math.min(0.9, cut * 1.1), 0],
          [1, 1, 'quadIn'],
        ],
        ...more,
      })
    }
    layer(strike + 0.17 + heavy * 0.14, { radius, width: 0.62 + heavy * 0.75, rough: 0.6, glow: 0.85 + heavy * 0.4 })
    // A hard bright edge exactly where the blade went.
    layer(strike + 0.1 + heavy * 0.05, { radius: radius * 1.012, width: 0.13 + heavy * 0.1, rough: 0.08, glow: 1.7 + heavy })
    if (heavy > 0.45) {
      layer(strike + 0.34, { radius: radius * 0.94, width: 1.5, rough: 1, glow: 0.4, delay: 0.03 })
      fx.burst(streaks, Math.round(5 + heavy * 9), {
        shape: { kind: 'disc', radius: radius * 0.95, inner: radius * 0.7 },
        aim: 'tangent',
        speed: 0.45,
        size: 0.8,
      })
    }
  },
})

export const lunge = defineEffect({
  id: 'lunge',
  about: 'A point driven straight ahead.',
  palette: 'steel',
  reach: 2.6,
  seconds: 0.6,
  peak: 0.07,
  frame: 'flight',
  build(fx) {
    const [strike, heavy, reach] = [fx.param('strike', 0.06), fx.param('heavy', 0), fx.param('radius', 2.4)]
    const life = strike + 0.12 + heavy * 0.08
    const cut = Math.min(0.7, (strike / life) * 0.8)
    fx.beam({
      along: 'dir',
      length: [
        [0, 0.7],
        [cut, reach, 'expoOut'],
        [1, reach * 1.04],
      ],
      radius: [
        [0, 0.09 + heavy * 0.09],
        [cut, 0.07 + heavy * 0.07],
        [1, 0],
      ],
      startWidth: 0.12,
      endWidth: 0,
      life,
      flow: 40,
      flares: false,
    })
    const rings = heavy > 0.45 ? 3 : 1
    for (let i = 0; i < rings; i++)
      fx.ring({
        along: 'dir',
        at: [0, 0, -reach * (0.42 + i * 0.2)],
        delay: strike * 0.5 + i * 0.02,
        radius: rush(0.34 + heavy * 0.42 - i * 0.12, 0.2),
        width: [
          [0, 0.4],
          [1, 0.1],
        ],
        life: 0.2,
        erode: gone,
        glow: 0.8,
      })
    fx.at(strike * 0.7, (f) =>
      f.flare({
        style: 'star',
        at: [0, 0, -reach],
        size: [
          [0, 0.3],
          [0.25, 0.9 + heavy * 1.1, 'expoOut'],
          [1, 0.1],
        ],
        life: 0.16,
      }),
    )
    if (heavy > 0.45) fx.burst(streaks, 10, { aim: 'forward', speed: 0.8, at: [0, 0, -reach * 0.4] })
  },
})

/** Steel meeting a body. The whole effect leans the way the blow travels. */
export const blow = defineEffect({
  id: 'blow',
  about: 'A weapon connects: a flash held for a few frames, and sparks thrown the way it was going.',
  palette: 'steel',
  reach: 1.6,
  seconds: 0.7,
  peak: 0.07,
  frame: 'flight',
  build(fx) {
    const power = fx.param('power', 0.3)
    // A heavy blow holds still so that people can read the pose. White must not cover it,
    // so strength shows as sparks, force, and a longer line instead of a bigger flash.
    crack(fx, 0.95)
    // A line across the wound, along the cut.
    fx.flare({
      style: 'star',
      size: [
        [0, 1.5 - power * 0.3],
        [0.3, 1.9 - power * 0.4, 'expoOut'],
        [1, 0.2],
      ],
      stretch: 4.5 + power * 2.5,
      spin: 0,
      life: 0.13,
    })
      .burst(sparks, Math.round(9 + power * 20), { up: [0, 0.3, -1], speed: 0.7 + power * 0.8 })
      .burst(streaks, Math.round(5 + power * 9), { up: [0, 0.12, -1], speed: 0.6 + power * 0.8 })
      .light({ bright: 0.5 + power * 0.4, reach: 4 + power * 4, life: 0.16, priority: 1 })
    if (power > 0.45) {
      fx.ring({
        along: 'dir',
        radius: rush(0.8 + power * 0.9, 0.2),
        width: [
          [0, 0.5],
          [1, 0.08],
        ],
        life: 0.26,
        erode: gone,
      })
      fx.burst(glints, 5).distort({
        look: 'shock',
        size: [
          [0, 0.4],
          [1, 2.6 + power * 2, 'expoOut'],
        ],
        power: 0.55,
        life: 0.22,
      })
    }
  },
})

export const splat = defineEffect({
  id: 'splat',
  about: 'A body thrown into a wall: the stone cracks and gives up its dust.',
  palette: 'physical',
  reach: 2,
  seconds: 1.4,
  peak: 0.16,
  build(fx) {
    crack(fx, 1.8)
    shock(fx, 1.7, 0.35)
    kick(fx, 1.1)
    debris(fx, 18, { speed: 0.8, spread: 0.7 })
    scar(fx, 'cracks', 1.05, 9, {
      heat: [
        [0, 0.4],
        [0.022, 0],
        [1, 0],
      ],
    })
  },
})

export const slam = defineEffect({
  id: 'slam',
  about: 'A heavy weapon meets the floor.',
  palette: 'physical',
  reach: 2.6,
  seconds: 1.3,
  peak: 0.18,
  build(fx) {
    crack(fx, 1.7)
    shock(fx, 2.6, 0.42)
    kick(fx, 1.9)
    debris(fx, 22, { spread: 1, speed: 1 })
    scar(fx, 'cracks', 1.5, 7, {
      heat: [
        [0, 0.6],
        [0.03, 0],
        [1, 0],
      ],
    })
    fx.light({ bright: 0.8, reach: 7, life: 0.25 }).distort({
      look: 'shock',
      size: [
        [0, 0.8],
        [1, 5.5, 'expoOut'],
      ],
      life: 0.3,
    })
  },
})
