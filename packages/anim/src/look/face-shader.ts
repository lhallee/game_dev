import { noiseAt } from '@gf/render'
import {
  abs,
  atan,
  clamp,
  cos,
  dot,
  exp,
  float,
  fwidth,
  length,
  max,
  min,
  mix,
  type N,
  pow,
  sin,
  smoothstep,
  step,
  vec2,
  vec3,
} from '@gf/render/tsl'

/** The same vectors as `FaceData`, as shader nodes. */
export interface FaceNodes {
  eye: N
  lid: N
  iris: N
  irisLeft: N
  glint: N
  glintLeft: N
  brow: N
  browInk: N
  lash: N
  mouth: N
  lip: N
  blush: N
  age: N
  shadow: N
  nose: N
  markA: N[]
  markB: N[]
  look: N
  mood: N
  talk: N
  tone: N
}

/** Fill of a shape from its distance field, with one pixel of smoothing at any distance. */
const fill = (d: N): N => clamp(float(0.5).sub(d.div(max(fwidth(d), 1e-5))), 0, 1)
/** Soft fill, for shading and blush. */
const soft = (d: N, w: N | number): N => smoothstep(float(w), float(0), d)
/** Distance to a stroke from a to b that narrows to a point. */
const stroke = (p: N, a: N, b: N, r: N | number): N => {
  const pa = p.sub(a)
  const ba = b.sub(a)
  const h = clamp(dot(pa, ba).div(max(dot(ba, ba), 1e-6)), 0, 1)
  return length(pa.sub(ba.mul(h))).sub(float(r).mul(h.oneMinus()))
}
const one = (x: N): N => clamp(x, 0, 1)

/**
 * Draw a face onto a head. `p` is the position in head lengths, `skin` the
 * base color. Everything is computed as crisp shapes rather than read from a
 * texture, so eyes stay sharp in a close-up and any part can move.
 */
export function drawFace(f: FaceNodes, pos: N, skin: N): { color: N; rough: N; glow: N } {
  const p = pos.xy.toVar()
  // Only the front of the head has a face; ears are marked by a large z.
  const front = smoothstep(-0.07, -0.13, pos.z).toVar()
  const ax = abs(p.x).toVar()
  const right = step(0, p.x).toVar()
  const side = right.mul(2).sub(1)

  const col = skin.toVar()
  const ink = f.lash.xyz
  const deep = skin.mul(vec3(0.6, 0.42, 0.42)).toVar()

  // --- color in the skin ---
  const flush = f.tone.x
  const cheek = length(vec2(ax.sub(0.2), p.y.sub(0.315)).div(vec2(0.105, 0.062)))
  const across = length(vec2(p.x, p.y.sub(0.325)).div(vec2(0.24, 0.045)))
  const pink = soft(cheek, 1.0)
    .mul(f.blush.w.mul(0.75).add(flush.mul(0.75)))
    .add(soft(across, 1).mul(flush.mul(0.55)))
  col.assign(mix(col, f.blush.xyz, one(pink)))
  const freckle = smoothstep(0.17, 0.09, noiseAt(p.mul(1.45), 0).z)
    .mul(soft(length(vec2(ax.sub(0.12), p.y.sub(0.32)).div(vec2(0.17, 0.09))), 1.1))
    .mul(f.age.y)
  col.assign(mix(col, deep, freckle.mul(0.55)))
  col.assign(mix(col, vec3(dot(skin, vec3(0.3, 0.55, 0.15))).mul(vec3(0.97, 1.0, 1.03)), f.tone.y.mul(0.55)))

  // --- eye space: x runs from the inner corner (-1) to the outer (1), y in the same units ---
  const blink = mix(f.look.x, f.look.y, right)
  const smile = f.mood.w
  const ex = ax.sub(f.eye.x).div(f.eye.z).toVar()
  const ey0 = p.y.sub(f.eye.y).div(f.eye.z).toVar()
  const ey = ey0.sub(f.lid.x.mul(ex)).toVar()
  const wide = f.mood.z
  const H = f.eye.w.div(f.eye.z).mul(wide.mul(0.35).add(1)).toVar()
  const low = f.lid.w
  const arch = (x: N, e: N | number): N => pow(max(x.mul(x).oneMinus(), 0), e)
  const upperOpen = (x: N): N => H.mul(arch(x, f.lid.y)).mul(x.mul(f.lid.z).add(1))
  const lowerOpen = (x: N): N => low.negate().mul(arch(x, 0.72)).mul(x.mul(0.22).add(1)).mul(smile.mul(0.75).oneMinus())
  // Closed lids rest along the lower lid, or curve upward in a smile.
  const closed = (x: N): N => mix(low.mul(-0.86).mul(arch(x, 0.8)), H.mul(0.5).mul(arch(x, 0.85)).sub(0.16), smile)
  const lidded = blink.mul(0.96)
  const upper = (x: N): N => mix(upperOpen(x), closed(x), lidded)
  const U = upper(ex).toVar()
  const L = mix(lowerOpen(ex), closed(ex), lidded.mul(smile.mul(0.8).add(0.2))).toVar()
  const outside = max(abs(ex).sub(1), 0)
  const open = fill(max(ey.sub(U), L.sub(ey)).add(outside))
    .mul(smoothstep(0.985, 0.9, blink))
    .toVar()

  // --- lids and shadow around the eye ---
  const socket = soft(length(vec2(ex.sub(0.12), ey.sub(H.mul(0.55))).div(vec2(1.3, H.mul(1.0).add(0.28)))), 1.05)
  col.assign(mix(col, f.shadow.xyz, socket.mul(smoothstep(-0.1, 0.35, ey)).mul(f.shadow.w)))
  const creaseY = U.add(mix(0.24, 0.16, blink)).add(ex.mul(0.05))
  const crease = fill(abs(ey.sub(creaseY)).sub(0.022))
    .mul(smoothstep(-0.95, -0.45, ex))
    .mul(smoothstep(1.12, 0.7, ex))
    .mul(blink.mul(0.6).oneMinus())
  col.assign(mix(col, deep, crease.mul(0.6)))
  // Age gathers under and beside the eyes.
  const lines = f.age.x
  const bag = soft(abs(ey.add(low.mul(1.55)).add(arch(ex.mul(0.9), 0.8).mul(0.18))), 0.1).mul(smoothstep(1.0, 0.4, abs(ex)))
  col.assign(mix(col, deep, bag.mul(lines).mul(0.42)))
  const foot = min(
    stroke(vec2(ex, ey), vec2(1.24, 0.1), vec2(1.72, 0.34), 0.026),
    min(stroke(vec2(ex, ey), vec2(1.26, -0.04), vec2(1.78, -0.02), 0.026), stroke(vec2(ex, ey), vec2(1.2, -0.2), vec2(1.66, -0.38), 0.024)),
  )
  col.assign(
    mix(
      col,
      deep,
      fill(foot)
        .mul(smoothstep(0.35, 0.9, lines))
        .mul(0.5),
    ),
  )

  // --- the eyeball ---
  const irisCol = mix(f.irisLeft, f.iris, right)
  const glintCol = mix(f.glintLeft, f.glint, right)
  const rI = irisCol.w.mul(wide.max(0).mul(-0.22).add(1))
  const gaze = vec2(f.look.z.mul(side).mul(0.32), f.look.w.mul(0.24))
  const center = vec2(gaze.x.sub(0.02), gaze.y.add(H.sub(low).mul(0.5)).add(0.02))
  const q = vec2(ex.sub(center.x).div(0.86), ey0.sub(center.y)).div(rI).toVar()
  const r = length(q).toVar()
  const up = q.y.mul(0.5).add(0.5)
  const topShade = smoothstep(-0.62, 0.04, ey.sub(U))
  // Beside dark skin, the same white looks like a lamp.
  const calm = mix(0.7, 1, smoothstep(0.05, 0.42, dot(skin, vec3(0.3, 0.59, 0.11))))
  const white = mix(vec3(0.93, 0.93, 0.95), vec3(0.5, 0.53, 0.68), topShade.mul(0.72))
    .mul(mix(1, 0.86, smoothstep(0.55, 1, abs(ex))))
    .mul(calm)
  const spoke = sin(
    atan(q.y, q.x)
      .mul(17)
      .add(sin(atan(q.y, q.x).mul(5)).mul(1.6)),
  )
  const body = mix(glintCol.xyz, irisCol.xyz, smoothstep(0.12, 0.62, up)).toVar()
  body.mulAssign(mix(1, 0.3, smoothstep(0.52, 0.98, up)))
  body.mulAssign(
    spoke
      .mul(0.13)
      .mul(smoothstep(0.35, 0.6, r))
      .add(1),
  )
  body.addAssign(
    glintCol.xyz
      .mul(0.5)
      .mul(smoothstep(0.5, 0.72, r))
      .mul(smoothstep(0.98, 0.8, r))
      .mul(smoothstep(0.46, 0.08, up)),
  )
  body.mulAssign(mix(1, 0.26, smoothstep(0.8, 0.93, r)))
  const pr = length(q.sub(vec2(0, 0.03)).mul(vec2(float(1).div(max(f.lip.w, 0.05)), 1)))
  const pupil = fill(pr.sub(glintCol.w)).mul(step(0.01, glintCol.w))
  body.assign(mix(body, irisCol.xyz.mul(0.08).add(vec3(0.006, 0.005, 0.01)), pupil))
  const iris = fill(r.sub(1))
  const eyeCol = mix(white, body, iris)
    .mul(mix(1, 0.72, topShade.mul(iris)))
    .toVar()
  // Highlights sit on the same side of both eyes, as if from one window.
  const wq = vec2(q.x.mul(side), q.y)
  const spark = max(
    fill(length(wq.sub(vec2(0.33, 0.36)).div(vec2(0.25, 0.3))).sub(1)),
    max(
      fill(length(wq.sub(vec2(-0.36, -0.46)).div(vec2(0.13, 0.15))).sub(1)).mul(0.85),
      fill(length(wq.sub(vec2(-0.12, 0.6)).div(vec2(0.09, 0.08))).sub(1)).mul(0.6),
    ),
  ).toVar()
  eyeCol.assign(mix(eyeCol, vec3(1), spark.mul(mix(0.7, 1, iris))))
  const inner = smoothstep(-0.72, -0.98, ex)
  eyeCol.assign(mix(eyeCol, vec3(0.72, 0.4, 0.4), inner.mul(0.5)))
  col.assign(mix(col, eyeCol, open))
  const eyeGlow = f.age.w.add(f.tone.z)
  const glow = glintCol.xyz
    .mul(open)
    .mul(iris)
    .mul(eyeGlow)
    .mul(mix(1, 0.15, pupil))
    .toVar()

  // --- lashes: one confident brush stroke, heavier toward the outside, with a flick ---
  const lashW = f.lash.w
  const T = lashW.mul(0.13).add(0.075)
  const wing = lashW.mul(0.2).add(0.06)
  const lx = clamp(ex, -1, 1)
  const Ul = upper(lx)
    .add(max(ex.sub(1), 0).mul(0.55))
    .toVar()
  const th = T.mul(mix(0.42, 1.25, smoothstep(-0.95, 0.65, ex)))
    .mul(smoothstep(-1.1, -0.86, ex))
    .mul(smoothstep(wing.add(1), 0.86, ex))
    .toVar()
  const line = max(ey.sub(Ul.add(th)), Ul.sub(th.mul(0.32)).sub(ey))
  const lineSpan = smoothstep(-1.1, -0.98, ex).mul(smoothstep(wing.add(1), wing.add(0.96), ex))
  const at = (x: number): N => vec2(x, upper(float(x)).add(0.02))
  const e2 = vec2(ex, ey)
  const fl = lashW
  const spikes = min(
    stroke(e2, at(0.93), at(0.93).add(vec2(0.34, 0.2).mul(fl)), T.mul(0.52)),
    min(
      stroke(e2, at(0.74), at(0.74).add(vec2(0.24, 0.31).mul(fl)), T.mul(0.46)),
      stroke(e2, at(0.46), at(0.46).add(vec2(0.14, 0.27).mul(fl)), T.mul(0.38)),
    ),
  )
  const lash = max(fill(line).mul(lineSpan), fill(spikes).mul(smoothstep(0.3, 0.55, lashW)))
  // Under-lash: only the outer half, and finer.
  const lowTh = lashW
    .mul(0.034)
    .add(0.018)
    .mul(smoothstep(-0.35, 0.75, ex))
    .mul(smoothstep(1.1, 0.9, ex))
  const under = fill(abs(ey.sub(L).add(0.02)).sub(lowTh))
    .mul(smoothstep(-0.4, 0.1, ex))
    .mul(smoothstep(1.1, 0.98, ex))
    .mul(blink.oneMinus())
    .mul(0.78)
  const underSoft = fill(abs(ey.sub(L).add(0.012)).sub(0.014))
    .mul(smoothstep(1.02, 0.9, abs(ex)))
    .mul(0.4)
  col.assign(mix(col, deep, underSoft))
  col.assign(mix(col, ink, under))
  col.assign(mix(col, ink, lash))

  // --- brows ---
  const bIn = f.eye.x.sub(f.eye.z.mul(1.02))
  const bt = ax.sub(bIn).div(f.brow.y).toVar()
  const slant = f.brow.w.add(f.mood.y.mul(0.042))
  const bLift = f.brow.x.add(f.mood.x.mul(0.034)).sub(blink.mul(0.006))
  const by = p.y
    .sub(bLift)
    .sub(slant.mul(bt.sub(0.55)))
    .sub(f.browInk.w.mul(sin(one(bt).mul(Math.PI)).add(-0.35)).mul(1.5))
  const bw = f.brow.z
    .mul(smoothstep(-0.03, 0.16, bt))
    .mul(pow(max(bt.oneMinus(), 0), 0.62))
    .mul(1.15)
  const brow = fill(
    abs(by)
      .sub(bw)
      .add(max(bt.sub(1), 0))
      .add(max(bt.negate(), 0)),
  )
  col.assign(mix(col, f.browInk.xyz, brow.mul(0.94)))

  // --- nose: a hint of shadow under the tip ---
  const ny = f.nose.x
  const noseShade = soft(length(vec2(p.x, p.y.sub(ny.sub(0.018))).div(vec2(0.034, 0.0125))), 1).mul(f.nose.y)
  col.assign(mix(col, deep, noseShade.mul(0.62)))
  const nostril = soft(length(vec2(ax.sub(0.0165), p.y.sub(ny.sub(0.0165))).div(vec2(0.0095, 0.0055))), 1).mul(f.nose.z)
  col.assign(mix(col, deep.mul(0.55), nostril.mul(0.8)))
  const tip = soft(length(vec2(p.x.sub(0.004), p.y.sub(ny.add(0.012))).div(vec2(0.013, 0.012))), 1).mul(f.nose.y)
  col.assign(mix(col, skin.mul(1.12).add(0.02), tip.mul(0.5)))

  // --- mouth ---
  const talk = f.talk
  const mw = f.mouth.y.mul(talk.y.mul(0.42).add(1)).mul(talk.x.mul(0.06).add(1)).toVar()
  const mx = p.x.div(mw).toVar()
  const mc = clamp(mx, -1.1, 1.1)
  const bow = arch(mc.mul(0.9), 0.7)
  const curve = f.nose.w.add(talk.z)
  const lineY = f.mouth.x
    .add(curve.mul(0.021).mul(mc.mul(mc).sub(0.35)))
    .add(cos(mc.mul(6.2)).mul(0.0012))
    .toVar()
  const gape = talk.x
  const top = lineY.add(gape.mul(0.011).mul(bow)).toVar()
  const bot = lineY.sub(gape.mul(0.088).mul(pow(bow, 0.8)).mul(talk.y.mul(-0.3).add(1))).toVar()
  const my = p.y
  const full = f.mouth.z
  // Lips, tinted around the opening.
  const lipTop = top.add(
    full
      .mul(0.0165)
      .mul(arch(mc, 0.8))
      .mul(cos(mc.mul(4.2)).mul(-0.16).add(0.9)),
  )
  const lipBot = bot.sub(full.mul(0.024).mul(arch(mc.mul(1.12), 0.62)))
  const lips = fill(max(my.sub(lipTop), lipBot.sub(my)).add(max(abs(mx).sub(1), 0).mul(0.05)))
  col.assign(mix(col, f.lip.xyz, lips.mul(f.mouth.w)))
  const shine = soft(length(vec2(mx.add(0.05).div(0.32), my.sub(mix(bot, lipBot, 0.45)).div(0.0042))), 1)
    .mul(full)
    .mul(f.mouth.w)
  col.assign(mix(col, f.lip.xyz.mul(1.35).add(0.06), shine.mul(0.55)))
  const inside = max(my.sub(top), bot.sub(my))
    .add(max(abs(mx).sub(1), 0).mul(0.05))
    .toVar()
  const hole = fill(inside)
    .mul(smoothstep(0.02, 0.08, gape))
    .toVar()
  const mouthCol = mix(vec3(0.2, 0.035, 0.045), vec3(0.075, 0.012, 0.02), smoothstep(0, 0.035, top.sub(my))).toVar()
  const tongue = fill(length(vec2(mx.div(0.62), my.sub(bot).div(gape.mul(0.04).add(0.002)))).sub(1))
  mouthCol.assign(mix(mouthCol, vec3(0.62, 0.17, 0.19), tongue))
  const teethTop = fill(max(top.sub(my).sub(gape.mul(0.008).add(0.0065)), abs(mx).sub(0.86).mul(0.05)))
  const teethLow = fill(max(my.sub(bot).sub(0.007), abs(mx).sub(0.72).mul(0.05)))
    .mul(smoothstep(0.75, 1, talk.w))
    .mul(smoothstep(0.55, 0.3, gape))
  mouthCol.assign(mix(mouthCol, vec3(0.86, 0.85, 0.84), max(teethTop, teethLow).mul(smoothstep(0.1, 0.4, talk.w))))
  col.assign(mix(col, mouthCol, hole))
  const lineTh = float(0.0036)
    .mul(mix(1, 0.35, smoothstep(0.2, 1, abs(mx))))
    .add(0.0009)
  const shut = fill(
    abs(my.sub(top))
      .sub(lineTh)
      .add(max(abs(mx).sub(1), 0).mul(0.05)),
  )
  const lipLine = mix(deep.mul(0.62), f.lip.xyz.mul(0.32), f.mouth.w.mul(0.6))
  col.assign(mix(col, lipLine, shut.mul(0.92)))
  const lower = fill(
    abs(my.sub(bot))
      .sub(0.0014)
      .add(max(abs(mx).sub(0.92), 0).mul(0.05)),
  ).mul(smoothstep(0.03, 0.1, gape))
  col.assign(mix(col, lipLine, lower.mul(0.7)))
  const below = soft(length(vec2(mx.div(0.5), my.sub(lipBot.sub(0.0125)).div(0.0085))), 1)
  col.assign(mix(col, deep, below.mul(0.2)))

  // --- lines of age ---
  const fold = abs(ax.sub(mix(0.062, 0.128, smoothstep(0.278, 0.15, p.y)))).sub(0.001)
  const folds = soft(fold, 0.011)
    .mul(smoothstep(0.13, 0.175, p.y))
    .mul(smoothstep(0.288, 0.262, p.y))
  col.assign(mix(col, deep, folds.mul(lines).mul(0.5)))
  const forehead = (y: number, w: number): N =>
    soft(abs(p.y.sub(y).sub(cos(p.x.mul(8)).mul(0.012))), 0.0065).mul(smoothstep(w, w * 0.4, ax))
  col.assign(
    mix(
      col,
      deep,
      max(forehead(0.665, 0.2), forehead(0.705, 0.17))
        .mul(smoothstep(0.35, 1, lines))
        .mul(0.36),
    ),
  )

  // --- stubble ---
  const jaw = smoothstep(0.02, -0.05, p.y.sub(ax.mul(0.62).add(0.165)))
    .max(soft(length(vec2(p.x, p.y.sub(0.212)).div(vec2(0.085, 0.022))), 1.2))
    .mul(fill(max(my.sub(lipTop.add(0.002)), lipBot.sub(my)).add(max(abs(mx).sub(1), 0).mul(0.05))).oneMinus())
  const grain = noiseAt(p.mul(9.5)).w
  col.assign(mix(col, mix(col.mul(0.7), f.browInk.xyz, 0.35), jaw.mul(f.age.z).mul(grain.mul(0.5).add(0.32))))

  // --- marks ---
  f.markA.forEach((a, i) => {
    const b = f.markB[i]
    const mirror = step(5, a.x)
    const pp = vec2(mix(p.x, ax, mirror), p.y)
    const from = vec2(a.x.sub(mirror.mul(10)), a.y)
    const pa = pp.sub(from)
    const ba = a.zw.sub(from)
    const h = clamp(dot(pa, ba).div(max(dot(ba, ba), 1e-6)), 0, 1)
    const w = abs(b.w).mul(mix(1, h.oneMinus().mul(0.85).add(0.15), step(b.w, 0)))
    const d = length(pa.sub(ba.mul(h))).sub(w)
    col.assign(
      mix(
        col,
        b.xyz,
        fill(d)
          .mul(open.oneMinus())
          .mul(step(1e-5, abs(b.w)))
          .mul(0.92),
      ),
    )
  })

  void exp
  const eyeMask = open.mul(front)
  return {
    color: mix(skin, col, front),
    rough: mix(0.6, 0.24, eyeMask),
    glow: mix(vec3(0), glow.add(eyeMask.mul(spark).mul(0.0)), front),
  }
}
