// biome-ignore-all format: one particle to a few lines reads as a table
import { defineParticles } from '../particle-def.ts'

/*
 * Particles shared by the library. Sizes vary by three or four times within
 * each kind on purpose: even sizes read as noise, uneven ones as matter.
 */

// --- fire and sparks ---

/** Sparks that climb and wander on hot air. */
export const embers = defineParticles({
  id: 'embers', sprite: 'ember', facing: 'motion', life: [0.8, 2.4], size: [0.02, 0.09], aim: 'up', cone: 75, speed: [1.5, 7.5], drag: 1.8, gravity: -0.12, wind: 0.6,
  turbulence: { amount: 0.5, size: 1.7, speed: 1.1 }, stretch: 0.03, glow: 1.6, heatOver: [[0, 0.05], [1, 0.72]], sizeOver: [[0, 1], [0.7, 0.85], [1, 0]],
})
/** Bright metal sparks: fast, heavy, and bouncing. */
export const sparks = defineParticles({
  id: 'sparks', sprite: 'spark', facing: 'motion', life: [0.2, 0.65], size: [0.025, 0.08], aim: 'up', cone: 60, speed: [5, 19], drag: 2.4, gravity: 1.7, stretch: 0.05, glow: 2,
  heatOver: [[0, 0], [1, 0.6]], sizeOver: [[0, 1], [1, 0.3]], ground: 'bounce', priority: 2,
})
/** Lines racing outward. They give a burst its direction in the first frames. */
export const streaks = defineParticles({
  id: 'streaks', sprite: 'spark', facing: 'motion', life: [0.1, 0.32], size: [0.05, 0.15], shape: { kind: 'sphere', radius: 0.15 }, aim: 'out', speed: [12, 38], drag: 7, stretch: 0.055, glow: 1.9,
  heatOver: [[0, 0], [1, 0.5]], priority: 2,
})
/** Burning lumps thrown in arcs, each dragging a line of light. */
export const cinders = defineParticles({
  id: 'cinders', kind: 'streamer', life: [0.7, 1.8], size: [0.04, 0.14], aim: 'up', cone: 74, speed: [6, 17], drag: 0.6, gravity: 1.1, trail: 0.15, glow: 1.6, heatOver: [[0, 0], [1, 0.65]], ground: 'bounce', priority: 2,
})
/** Short crooked sparks of electricity. */
export const crackle = defineParticles({
  id: 'crackle', kind: 'streamer', life: [0.1, 0.36], size: [0.02, 0.06], shape: { kind: 'sphere', radius: 0.25 }, aim: 'out', cone: 50, speed: [5, 15], drag: 5, trail: 0.08,
  turbulence: { amount: 0.5, size: 0.35, speed: 9 }, glow: 2, heatOver: [[0, 0], [1, 0.45]], priority: 2,
})

// --- dust and smoke ---

/** Dust pushed along the ground. */
export const dust = defineParticles({
  id: 'dust', kind: 'soft', sprite: ['dust', 'bank'], life: [0.6, 1.5], size: [0.3, 1], shape: { kind: 'cylinder', radius: 0.25, height: 0.08 }, aim: 'out', cone: 24, speed: [0.8, 4], drag: 4, gravity: -0.015, wind: 0.4,
  sizeOver: [[0, 0.35], [0.3, 1, 'quadOut'], [1, 1.45]], alphaOver: [[0, 0], [0.06, 0.52], [0.4, 0.34], [1, 0]], erodeOver: [[0, 0.04], [1, 0.2]], glow: 0, lit: 0.95, cover: 0.8, crisp: 0.1, palette: 'dust', spin: [-0.15, 0.15], soft: 0.3,
})
/** Smoke that rises, spreads, and thins. */
export const smoke = defineParticles({
  id: 'smoke', kind: 'soft', sprite: ['smoke', 'smoke2'], life: [1.8, 3.8], size: [0.5, 1.4], shape: { kind: 'disc', radius: 0.3 }, aim: 'up', cone: 20, speed: [0.7, 2.2], drag: 0.7, gravity: -0.05, wind: 0.7,
  turbulence: { amount: 0.35, size: 2.4, speed: 0.4 }, sizeOver: [[0, 0.45], [0.4, 1.05], [1, 1.9]], alphaOver: [[0, 0], [0.1, 0.75], [0.5, 0.5], [1, 0]], erodeOver: [[0, 0.04], [1, 0.16]], glow: 0, lit: 1.2, cover: 0.85, crisp: 0.12, palette: 'smoke',
  spin: [-0.08, 0.08], soft: 0.8,
})
/** Smoke to hide in: thick, slow, and hardly moved by the wind. */
export const smokescreen = defineParticles({
  id: 'smokescreen', kind: 'soft', sprite: ['smoke', 'smoke2'], life: [1.5, 3], size: [1.1, 2], shape: { kind: 'cylinder', radius: 0.9, height: 1.3 }, aim: 'out', cone: 30, speed: [0.6, 3.2], drag: 2.6, gravity: -0.02, wind: 0.1,
  turbulence: { amount: 0.25, size: 2.4, speed: 0.4 }, sizeOver: [[0, 0.3], [0.16, 1, 'quadOut'], [1, 1.5]], alphaOver: [[0, 0], [0.04, 0.95], [0.5, 0.75], [1, 0]], erodeOver: [[0, 0.02], [1, 0.3]], glow: 0, lit: 1.1, cover: 0.92, crisp: 0.14, palette: 'smoke',
  spin: [-0.06, 0.06], soft: 0.6,
})
/** Wood smoke from a chimney: a pale thread that widens, leans with the wind, and is gone. */
export const hearthSmoke = defineParticles({
  id: 'hearth-smoke', kind: 'soft', sprite: ['dust', 'bank'], life: [5, 8.5], size: [0.3, 0.55], shape: { kind: 'disc', radius: 0.05 }, aim: 'up', cone: 4, speed: [1, 1.3], drag: 0.12, gravity: -0.012, wind: 0.8,
  turbulence: { amount: 0.3, size: 3.4, speed: 0.25 }, sizeOver: [[0, 0.75], [0.3, 1.7], [1, 5]], alphaOver: [[0, 0], [0.03, 0.32], [0.3, 0.2], [0.6, 0.08], [1, 0]], erodeOver: [[0, 0.04], [1, 0.16]], glow: 0, lit: 1, cover: 0.45, crisp: 0, palette: 'vapor',
  spin: [-0.05, 0.05], soft: 1, priority: 0,
})
/** Cold mist that hugs the ground. */
export const mist = defineParticles({
  id: 'mist', kind: 'soft', sprite: 'smoke', life: [1.6, 3.6], size: [0.8, 2.2], shape: { kind: 'disc', radius: 0.8 }, aim: 'out', speed: [0.2, 1.2], drag: 0.9, wind: 0.25,
  sizeOver: [[0, 0.6], [1, 1.5]], alphaOver: [[0, 0], [0.25, 0.45], [1, 0]], erodeOver: [[0, 0.08], [1, 0.25]], glow: 0.04, lit: 0.9, cover: 0.55, spin: [-0.04, 0.04], soft: 1, palette: 'snow', priority: 0,
})
/** Flakes of ash, dark against the light. */
export const ash = defineParticles({
  id: 'ash', kind: 'soft', sprite: ['cinder', 'flake'], facing: 'tumble', life: [1.2, 3.4], size: [0.025, 0.1], aim: 'up', cone: 40, speed: [0.3, 1.8], drag: 1.1, gravity: -0.03, wind: 1,
  turbulence: { amount: 0.5, size: 1.1, speed: 0.8 }, glow: 0.12, lit: 0.7, cover: 1, palette: 'ash', spin: [-1, 1], sizeOver: [[0, 1], [0.6, 0.9], [1, 0]],
})

// --- solid pieces ---

export const stones = defineParticles({
  id: 'stones', kind: 'rock', life: [1.1, 2.4], size: [0.035, 0.2], shape: { kind: 'disc', radius: 0.35 }, aim: 'up', cone: 55, speed: [2.5, 9], gravity: 1.5, drag: 0.15, spin: [0.5, 3], ground: 'bounce', palette: 'stone', glow: 0,
  sizeOver: [[0, 1], [0.8, 1], [1, 0]],
})
export const chips = defineParticles({
  id: 'chips', kind: 'shard', life: [0.7, 1.7], size: [0.05, 0.24], shape: { kind: 'sphere', radius: 0.12 }, aim: 'up', cone: 62, speed: [2.5, 9.5], gravity: 1.3, drag: 0.8, spin: [1, 5], ground: 'bounce', palette: 'wood', glow: 0,
  sizeOver: [[0, 1], [0.75, 1], [1, 0]],
})
/** Splinters of ice or glass. */
export const shards = defineParticles({
  id: 'shards', kind: 'shard', life: [0.7, 1.7], size: [0.05, 0.22], shape: { kind: 'sphere', radius: 0.25 }, aim: 'out', cone: 25, speed: [3, 11], gravity: 1.3, drag: 0.6, spin: [1, 4], ground: 'bounce', glow: 0.35,
  sizeOver: [[0, 1], [0.75, 1], [1, 0]],
})

// --- water, ice, and air ---

export const droplets = defineParticles({
  id: 'droplets', kind: 'soft', sprite: 'droplet', facing: 'motion', life: [0.4, 1.1], size: [0.03, 0.13], aim: 'up', cone: 58, speed: [2.5, 9], drag: 0.4, gravity: 1.3, stretch: 0.045, glow: 0.35, lit: 0.9, cover: 0.6, crisp: 0.8, ground: 'die',
  heatOver: 0.1, palette: 'water',
})
export const spray = defineParticles({
  id: 'spray', kind: 'soft', sprite: ['puff', 'smoke'], life: [0.4, 1], size: [0.3, 0.9], shape: { kind: 'disc', radius: 0.3 }, aim: 'up', cone: 45, speed: [1.5, 5], drag: 3, gravity: 0.25,
  sizeOver: [[0, 0.4], [1, 1.5]], alphaOver: [[0, 0], [0.1, 0.55], [1, 0]], erodeOver: [[0, 0.2], [1, 0.6]], glow: 0.05, lit: 1, cover: 0.5, palette: 'snow', spin: [-0.2, 0.2],
})
export const bubbles = defineParticles({
  id: 'bubbles', sprite: 'bubble', life: [0.7, 1.8], size: [0.04, 0.2], shape: { kind: 'disc', radius: 0.5 }, aim: 'up', cone: 30, speed: [0.5, 2], drag: 1.2, gravity: -0.05, turbulence: { amount: 0.2, size: 0.6, speed: 1.2 }, glow: 0.7,
  sizeOver: [[0, 0.3], [0.2, 1], [0.95, 1.05], [1, 0]],
})
export const flakes = defineParticles({
  id: 'flakes', sprite: ['snowflake', 'flake', 'star'], facing: 'tumble', life: [1.2, 3.2], size: [0.03, 0.13], shape: { kind: 'sphere', radius: 0.5 }, aim: 'out', cone: 40, speed: [0.6, 3], drag: 1.6, gravity: 0.05, wind: 0.5,
  turbulence: { amount: 0.4, size: 1.6, speed: 0.5 }, glow: 1.1, alphaOver: [[0, 0], [0.1, 1], [0.7, 0.9], [1, 0]], heatOver: 0.12, spin: [-0.6, 0.6],
})
/** Curved lines of moving air. */
export const gusts = defineParticles({
  id: 'gusts', kind: 'streamer', life: [0.3, 0.8], size: [0.025, 0.08], shape: { kind: 'sphere', radius: 0.5 }, aim: 'tangent', cone: 14, speed: [2, 6], drag: 1.4, orbit: [0.4, 1], trail: 0.26, glow: 0.8, heatOver: 0.25, cover: 0.2,
  alphaOver: [[0, 0], [0.3, 0.8], [1, 0]],
})

// --- living things ---

export const leaves = defineParticles({
  id: 'leaves', kind: 'soft', sprite: 'leaf', facing: 'tumble', life: [1.3, 3.4], size: [0.05, 0.15], shape: { kind: 'disc', radius: 0.5 }, aim: 'up', cone: 65, speed: [1.5, 6], drag: 2.2, gravity: 0.14, wind: 1,
  turbulence: { amount: 0.7, size: 1.6, speed: 0.7 }, spin: [-1.4, 1.4], glow: 0.06, lit: 1, cover: 1, crisp: 1, palette: 'leaf', ground: 'stop', sizeOver: [[0, 1], [0.85, 1], [1, 0]],
})
export const petals = defineParticles({ ...leaves, id: 'petals', sprite: 'petal', palette: 'petal', size: [0.04, 0.12], glow: 0.25, life: [1.8, 4.4], speed: [1, 4.5] })
export const feathers = defineParticles({ ...leaves, id: 'feathers', sprite: 'feather', palette: 'light', size: [0.1, 0.28], glow: 0.9, lit: 0.3, life: [2, 4.4], speed: [1, 4.5], crisp: 0.7 })

// --- magic ---

/** Slow points of light. */
export const motes = defineParticles({
  id: 'motes', sprite: 'glow', life: [1.2, 3.2], size: [0.03, 0.11], shape: { kind: 'disc', radius: 0.7 }, aim: 'up', cone: 28, speed: [0.4, 1.7], drag: 0.5, gravity: -0.02,
  turbulence: { amount: 0.3, size: 1.2, speed: 0.6 }, glow: 1.6, alphaOver: [[0, 0], [0.2, 1], [0.7, 1], [1, 0]], heatOver: [[0, 0], [1, 0.45]],
})
/** Four-pointed twinkles. */
export const glints = defineParticles({
  id: 'glints', sprite: 'star', life: [0.25, 0.8], size: [0.1, 0.42], shape: { kind: 'sphere', radius: 0.6 }, aim: 'out', speed: [0.2, 1.5], drag: 2, glow: 1.9, sizeOver: [[0, 0], [0.25, 1, 'backOut'], [0.5, 0.45], [0.7, 0.8], [1, 0]], heatOver: 0.05,
})
/** Points of light drawn in to the middle. */
export const gather = defineParticles({
  id: 'gather', sprite: 'ember', facing: 'motion', life: [0.3, 0.75], size: [0.02, 0.07], shape: { kind: 'sphere', radius: 1.5, shell: true }, aim: 'tangent', speed: [0.3, 1.2], gather: 2.4, stretch: 0.045, glow: 1.7,
  alphaOver: [[0, 0], [0.35, 1], [1, 1]], heatOver: [[0, 0.5], [1, 0]], follow: true,
})
/** Curved lines of light drawn in to the middle. */
export const inflow = defineParticles({
  id: 'inflow', kind: 'streamer', life: [0.4, 0.9], size: [0.02, 0.07], shape: { kind: 'sphere', radius: 1.7, shell: true }, aim: 'tangent', speed: [0.8, 2.6], gather: 2.6, trail: 0.2, glow: 1.5, alphaOver: [[0, 0], [0.35, 1], [1, 1]],
  heatOver: [[0, 0.6], [1, 0.1]], follow: true,
})
/** Ribbons that climb around whatever stands in the middle. */
export const climbers = defineParticles({
  id: 'climbers', kind: 'streamer', life: [0.7, 1.3], size: [0.03, 0.09], shape: { kind: 'disc', radius: 0.75, inner: 0.6 }, aim: 'up', speed: [1.2, 2.6], orbit: [0.7, 1.15], trail: 0.32, glow: 1.4, alphaOver: [[0, 0], [0.2, 1], [0.7, 1], [1, 0]],
  heatOver: [[0, 0], [1, 0.5]], follow: true,
})
/** Written signs that drift up and fade. */
export const signs = defineParticles({
  id: 'signs', sprite: ['rune1', 'rune2', 'rune3', 'rune4'], life: [0.8, 1.8], size: [0.12, 0.3], shape: { kind: 'disc', radius: 0.9, inner: 0.5 }, aim: 'up', speed: [0.5, 1.6], drag: 0.6, glow: 1.3, crisp: 0.7,
  alphaOver: [[0, 0], [0.15, 1], [0.6, 1], [1, 0]], heatOver: [[0, 0.1], [1, 0.5]], follow: true,
})
export const pluses = defineParticles({
  id: 'pluses', sprite: 'plus', life: [0.7, 1.5], size: [0.09, 0.26], shape: { kind: 'cylinder', radius: 0.55, height: 1.1 }, aim: 'up', speed: [0.5, 1.3], drag: 0.4, glow: 1.4, crisp: 0.6, sizeOver: [[0, 0], [0.18, 1.1, 'backOut'], [0.7, 1], [1, 0]],
  heatOver: [[0, 0.05], [1, 0.4]], follow: true,
})
/** Small flames with minds of their own. */
export const wisps = defineParticles({
  id: 'wisps', kind: 'streamer', life: [1.4, 3], size: [0.06, 0.2], shape: { kind: 'sphere', radius: 0.4 }, aim: 'up', cone: 60, speed: [0.4, 1.4], drag: 0.4, gravity: -0.03, trail: 0.5, turbulence: { amount: 0.9, size: 1.5, speed: 0.6 }, glow: 1.4,
  alphaOver: [[0, 0], [0.2, 1], [0.7, 1], [1, 0]], heatOver: [[0, 0.05], [1, 0.5]],
})
/** Stones that lose their weight. */
export const rising = defineParticles({
  id: 'rising', kind: 'rock', life: [1.2, 2.6], size: [0.025, 0.13], shape: { kind: 'disc', radius: 1.2, inner: 0.3 }, aim: 'up', cone: 6, speed: [0.3, 1.6], gravity: -0.1, drag: 0.1, spin: [-0.5, 0.5], palette: 'stone', glow: 0,
  sizeOver: [[0, 0], [0.12, 1], [0.8, 1], [1, 0]],
})

// --- held by something huge ---

/** Stones carried around a tornado. */
export const gyre = defineParticles({
  id: 'gyre', kind: 'rock', life: [1.8, 3.4], size: [0.08, 0.42], shape: { kind: 'cylinder', radius: 3, height: 2, shell: true }, aim: 'up', speed: [1.6, 5], gravity: -0.05, drag: 0.1, orbit: [0.7, 1.2], spin: [0.5, 3], palette: 'stone', glow: 0,
  sizeOver: [[0, 0], [0.1, 1], [0.85, 1], [1, 0]], follow: true,
})
export const gyreLeaves = defineParticles({
  id: 'gyre-leaves', kind: 'soft', sprite: 'leaf', facing: 'tumble', life: [1.6, 3.2], size: [0.1, 0.28], shape: { kind: 'cylinder', radius: 3.4, height: 3 }, aim: 'up', cone: 30, speed: [1.6, 5], orbit: [0.8, 1.4], spin: [-2, 2], palette: 'autumn', glow: 0.05, lit: 1, cover: 1, crisp: 1,
  sizeOver: [[0, 0], [0.1, 1], [0.85, 1], [1, 0]], follow: true,
})
/** Burning streaks that spiral down into a black hole. */
export const infall = defineParticles({
  id: 'infall', kind: 'streamer', life: [0.9, 1.9], size: [0.05, 0.17], shape: { kind: 'disc', radius: 8, inner: 4.5 }, aim: 'tangent', speed: [0.5, 2], orbit: [0.5, 0.95], gather: 1.7, trail: 0.26, glow: 1.5, alphaOver: [[0, 0], [0.3, 0.9], [1, 1]],
  heatOver: [[0, 0.75], [1, 0]], follow: true,
})
export const infallRock = defineParticles({
  id: 'infall-rock', kind: 'rock', life: [1.4, 2.6], size: [0.1, 0.5], shape: { kind: 'dome', radius: 8, shell: true }, aim: 'tangent', speed: [0.3, 1], orbit: [0.1, 0.4], gather: 2.2, spin: [0.5, 2.5], palette: 'stone', glow: 0, sizeOver: [[0, 0], [0.12, 1], [0.8, 0.8], [1, 0]], follow: true,
})

// --- simulated: they settle, pile up, and answer to forces ---

/** Fallen leaves that lie still until something stirs them. */
export const fallen = defineParticles({
  id: 'fallen', kind: 'swarm', sprite: 'leaf', facing: 'tumble', life: [14, 22], size: [0.09, 0.24], shape: { kind: 'disc', radius: 6 }, aim: 'up', cone: 80, speed: [0, 0.6], drag: 1.6, gravity: 0.16, wind: 0.5,
  turbulence: { amount: 1.1, size: 1.6, speed: 0.7 }, spin: [-0.2, 0.2], ground: 'stop', palette: 'autumn', glow: 0.05, lit: 1, cover: 1, crisp: 1, sizeOver: [[0, 0], [0.03, 1], [0.95, 1], [1, 0]],
})
/** Burning motes that stream around whatever moves through them. */
export const tide = defineParticles({
  id: 'tide', kind: 'swarm', sprite: 'ember', facing: 'motion', life: [2.4, 5.5], size: [0.018, 0.075], shape: { kind: 'sphere', radius: 2.4 }, aim: 'random', speed: [0.2, 1.6], drag: 0.7, gravity: -0.03,
  turbulence: { amount: 1.6, size: 1.5, speed: 0.6 }, stretch: 0.05, ground: 'bounce', glow: 1.7, crisp: 0, heatOver: [[0, 0.06], [1, 0.6]], sizeOver: [[0, 0], [0.05, 1], [0.7, 0.8], [1, 0]],
})
/** Sand: heavy, fine, and quick to settle. */
export const sand = defineParticles({
  id: 'sand', kind: 'swarm', sprite: 'dust', life: [5, 9], size: [0.03, 0.09], shape: { kind: 'disc', radius: 4 }, aim: 'up', cone: 40, speed: [0.5, 3], drag: 0.5, gravity: 0.9, wind: 0.3, ground: 'stop',
  palette: 'dust', glow: 0.02, lit: 1, cover: 1, crisp: 0.7, sizeOver: [[0, 0], [0.04, 1], [0.9, 1], [1, 0]],
})
