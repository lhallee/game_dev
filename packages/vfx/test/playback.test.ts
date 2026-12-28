import { at as standAt, Transform, teleport } from '@gf/core'
import { Object3D, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { defineEffect, defineParticles, paceFor } from '../src/index.ts'
import { headless, sameStage, skip } from './stage.ts'

const at = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
const flake = defineParticles({ id: 'test-flake', sprite: 'snowflake', life: 1, size: 0.1 })
/** Numbers per particle. */
const FLOATS = 32
const spark = defineParticles({ id: 'test-spark', life: [0.2, 0.4], size: 0.05, speed: 2, palette: 'fire' })

describe('playing effects', () => {
  it('ends by itself once its shapes are done', async () => {
    const { game, vfx } = await headless()
    const fx = vfx.spawn({ at: at(), seconds: 0.2 }).ring({ radius: 1, life: 0.5 })
    let ended = 0
    fx.onEnd(() => ended++)
    game.advance(0.4)
    expect(fx.alive).toBe(true)
    game.advance(0.2)
    expect(fx.alive).toBe(false)
    expect(ended).toBe(1)
    expect(vfx.active).toHaveLength(0)
    // Too late to join, so it runs at once.
    fx.onEnd(() => ended++)
    expect(ended).toBe(2)
  })

  it('runs until stopped when endless, then fades out', async () => {
    const { game, vfx } = await headless()
    const fx = vfx.spawn({ at: at(), seconds: Number.POSITIVE_INFINITY }).dome({ radius: 1, exit: 0.3 })
    game.advance(30)
    expect(fx.alive).toBe(true)
    fx.stop()
    game.advance(0.15)
    expect(fx.alive).toBe(true)
    game.advance(0.3)
    expect(fx.alive).toBe(false)
  })

  it('runs cues in order, and drops them when stopped', async () => {
    const { game, vfx } = await headless()
    const log: string[] = []
    const fx = vfx.spawn({ at: at(), seconds: 2 })
    fx.at(0.3, () => log.push('b')).at(0.1, (f) => {
      log.push('a')
      f.at(0.1, () => log.push('a2'))
    })
    fx.at(1, () => log.push('never'))
    game.advance(0.5)
    expect(log).toEqual(['a', 'a2', 'b'])
    fx.stop()
    game.advance(2)
    expect(log).toHaveLength(3)
  })

  it('freezes with hit stop and slows with slow motion', async () => {
    const { game, vfx } = await headless()
    const fx = vfx.spawn({ at: at(), seconds: 10 }).ring({ radius: 1, life: 10 })
    game.advance(0.5)
    const before = fx.age
    game.time.hitStop(0.25)
    game.advance(0.2)
    expect(fx.age - before).toBeLessThan(0.03)
    game.advance(0.2)
    const then = fx.age
    game.time.slowMo(4, 0.25)
    game.advance(1)
    expect(fx.age - then).toBeLessThan(0.6)
  })

  it('plays large effects more slowly', async () => {
    const { game, vfx } = await headless()
    expect(paceFor(0.5)).toBe(1)
    const [small, large] = [1, 10].map((scale) => vfx.spawn({ at: at(), scale, seconds: 1 }).ring({ radius: 1, life: 1 }))
    game.advance(1.1)
    expect(small.alive).toBe(false)
    expect(large.alive).toBe(true)
    game.advance(1.2)
    expect(large.alive).toBe(false)
  })

  it('gives a huge effect more snowflakes, not huge ones', async () => {
    const { game, vfx } = await sameStage()
    const ring = vfx.gpu!.particles.pools.glow.ring
    const flakes = (scale: number) => {
      const from = ring.head
      vfx.spawn({ at: at(), scale }).burst(flake, 40)
      const sizes = Array.from({ length: ring.head - from }, (_, k) => ring.data[((from + k) % ring.capacity) * FLOATS + 16])
      return { count: sizes.length, largest: Math.max(...sizes) }
    }
    const [one, huge] = [flakes(1), flakes(10)]
    expect(huge.count).toBeGreaterThan(one.count * 3)
    expect(huge.largest).toBeLessThan(one.largest * 2.5)
    expect(flakes(0.5).largest).toBeCloseTo(one.largest / 2, 1)
    game.advance(0.1)
  })

  it('gives the same effect twice for the same seed', async () => {
    const run = async () => {
      const { game, vfx } = await sameStage()
      const rings = Object.values(vfx.gpu!.particles.pools).map((p) => p.ring)
      const from = rings.map((r) => r.head)
      vfx.play('explosion', { at: at(2, 0, 1), seed: 77 })
      vfx.play('impact-lightning', { at: at(-2, 0, 1), seed: 5 })
      game.advance(0.4)
      expect(rings.reduce((n, r, i) => n + r.head - from[i], 0)).toBeGreaterThan(100)
      const one = (r: (typeof rings)[number], k: number) => r.data.slice((k % r.capacity) * FLOATS, ((k % r.capacity) + 1) * FLOATS)
      return rings.map((r, i) => Array.from({ length: r.head - from[i] }, (_, k) => one(r, from[i] + k)))
    }
    const [a, b] = [await run(), await run()]
    expect(a).toEqual(b)
  })
})

describe('placing effects', () => {
  it('stands up along the surface it hits, and faces along its direction', async () => {
    const { vfx } = await headless()
    const wall = vfx.spawn({ at: at(1, 2, 3), normal: at(1, 0, 0), dir: at(0, 0, -1) })
    expect(wall.point([0, 2, 0]).distanceTo(at(3, 2, 3))).toBeLessThan(1e-6)
    expect(wall.point([0, 0, -1]).distanceTo(at(1, 2, 2))).toBeLessThan(1e-6)
    const shot = vfx.spawn({ at: at(), dir: at(1, 1, 0), frame: 'flight', scale: 2 })
    const tip = shot.point([0, 0, -1])
    expect(tip.distanceTo(at(1, 1, 0).normalize().multiplyScalar(2))).toBeLessThan(1e-6)
    expect(shot.local(tip)[2]).toBeCloseTo(-1)
  })

  it('follows entities and scene objects, and lets go when they are gone', async () => {
    const { game, vfx } = await headless()
    const e = game.world.spawn(standAt(5, -1, 0))
    const bone = new Object3D()
    const root = new Object3D().add(bone)
    bone.position.set(0, 1, 0)
    root.updateMatrixWorld()
    const [a, b] = [e, bone].map((to) =>
      vfx.spawn({ at: at(), seconds: Number.POSITIVE_INFINITY, attach: to, offset: [0, 1, 0] }).dome({ radius: 1, exit: 0.1 }),
    )
    expect(a.position.toArray()).toEqual([5, 0, 0])
    expect(b.position.y).toBe(2)
    teleport(game.world.get(e, Transform)!, 6, 2, 0)
    bone.position.y = 3
    root.updateMatrixWorld()
    game.advance(1 / 60)
    expect(a.position.toArray()).toEqual([6, 3, 0])
    expect(b.position.y).toBe(4)
    game.world.destroy(e)
    root.remove(bone)
    game.advance(0.6)
    expect(a.alive || b.alive).toBe(false)
  })

  it('keeps its place in the world when the render origin moves', async () => {
    const { game, vfx } = await sameStage()
    const p = at(100_000, 0, -60_000)
    game.origin.copy(p)
    const pool = vfx.gpu!.particles.pools.glow
    const first = (pool.ring.head % pool.ring.capacity) * FLOATS
    const fx = vfx
      .spawn({ at: p.clone().add(at(3, 0, 0)), seconds: 5 })
      .ring({ radius: 1, life: 5 })
      .burst(spark, 20)
    game.advance(1 / 30)
    const before = pool.ring.data.slice(first, first + 3)
    expect(Math.abs(before[0] - 3)).toBeLessThan(0.5)
    game.setOrigin(p.x + 2048, 0, p.z)
    game.advance(1 / 60)
    expect(pool.ring.data[first]).toBeCloseTo(before[0] - 2048, 2)
    expect(pool.ring.data[first + 2]).toBeCloseTo(before[2], 3)
    expect(fx.position.x).toBe(p.x + 3)
    // Shapes are written relative to the new origin.
    const ring = [...vfx.gpu!.batches.values()].find((b) => b.mesh.name.includes('ring') && b.count > 0)
    expect(ring?.data[0]).toBeCloseTo(3 - 2048, 2)
  })
})

describe('running for a long time', () => {
  it('leaves nothing behind after a thousand effects', async () => {
    const { game, vfx, scene } = await sameStage()
    const gpu = vfx.gpu!
    const ids = [...vfx.library.keys()]
    vfx.play('explosion', { at: at() })
    game.advance(0.2)
    const [objects, lights] = [scene.children.length, gpu.lights.lights.length]
    for (let i = 0; i < 1000; i++) {
      const id = ids[i % ids.length]
      const fx = vfx.play(id, { at: at((i % 20) * 3, 0, -(i % 7) * 3), target: at(4, 1, -4), quiet: true })
      if (fx.seconds === Number.POSITIVE_INFINITY) fx.at(0.3, () => fx.stop())
      if (i % 4 === 0) game.advance(1 / 60)
    }
    expect(vfx.active.length).toBeGreaterThan(200)
    skip(game, 40)
    expect(vfx.active).toHaveLength(0)
    expect(scene.children.length).toBe(objects)
    expect(gpu.lights.lights.length).toBe(lights)
    expect(gpu.lights.lights.every((l) => l.intensity === 0)).toBe(true)
    for (const p of Object.values(gpu.particles.pools)) expect(p.ring.live).toBe(0)
    for (const b of gpu.batches.values()) expect(b.count).toBe(0)
    // Every slot for particles that ride an effect was handed back.
    const slots = Array.from({ length: 40 }, () => gpu.particles.takeFrame())
    expect(new Set(slots).size).toBe(40)
    expect(slots).not.toContain(0)
  })

  it('stays visible for the shader compiler until it has really been drawn', async () => {
    const { game, vfx } = await sameStage()
    const meshes = [...vfx.gpu!.batches.values()].map((b) => b.mesh)
    const visible = () => meshes.filter((m) => m.visible).length
    game.advance(0.1)
    expect(visible()).toBe(0)
    vfx.gpu!.warming = 2
    game.advance(0.5)
    expect(visible()).toBe(meshes.length)
    for (let i = 0; i < 3; i++) game.tick(1 / 60)
    expect(visible()).toBe(0)
  })

  it('keeps going when its clock starts over', async () => {
    const { game, vfx } = await sameStage()
    vfx.now = 599.9
    const fx = vfx.spawn({ at: at(), seconds: 1 }).burst(spark, 30)
    game.advance(0.05)
    expect(vfx.gpu!.particles.pools.glow.ring.live).toBeGreaterThan(0)
    // Records are kept a moment past the end, for their trails.
    game.advance(1.2)
    expect(vfx.now).toBeLessThan(2)
    expect(vfx.gpu!.particles.pools.glow.ring.live).toBe(0)
    expect(fx.alive).toBe(false)
  })

  it('clears a scene at once', async () => {
    const { game, vfx } = await sameStage()
    for (const id of ['tornado', 'aura', 'explosion']) vfx.play(id, { at: at() })
    game.advance(0.3)
    vfx.clear()
    game.advance(1 / 60)
    expect(vfx.active).toHaveLength(0)
    for (const p of Object.values(vfx.gpu!.particles.pools)) expect(p.ring.live).toBe(0)
  })

  it('thins ambience first when a pool fills up', async () => {
    const { vfx } = await sameStage()
    const pool = vfx.gpu!.particles.pools.glow.ring
    const count = (priority: 0 | 1 | 2) => {
      const from = pool.head
      vfx.spawn({ at: at() }).burst({ ...spark, id: `p${priority}`, priority }, 200)
      return pool.head - from
    }
    const empty = count(0)
    while (pool.fill < 0.8) pool.data[pool.push() + 7] = 1e9
    expect(count(0)).toBe(0)
    expect(count(1)).toBeLessThan(empty)
    expect(count(2)).toBeGreaterThanOrEqual(empty)
  })
})

describe('the library', () => {
  it('explains itself when a name is wrong', async () => {
    const { vfx } = await headless()
    expect(() => vfx.play('explosoin', { at: at() })).toThrow(/explosion/)
    // A wrong color is no reason to stop a game, so that only warns, and once.
    const said = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(vfx.palettes.row('fier')).toBe(0)
    expect(vfx.palettes.row('fier')).toBe(0)
    expect(said).toHaveBeenCalledTimes(1)
    expect(said.mock.calls[0][0]).toMatch(/fire/)
    said.mockRestore()
  })
  it('lets a game add and replace effects', async () => {
    let built = 0
    const mine = defineEffect({ id: 'explosion', about: 'Ours.', palette: 'fire', seconds: 0.1, build: () => void built++ })
    const { vfx } = await headless({ effects: [mine] })
    vfx.play('explosion', { at: at() })
    expect(built).toBe(1)
  })
})

describe('ghosts and dissolves', () => {
  it('leaves afterimages that fade, and gives a mesh its own material back', async () => {
    const { Mesh, MeshStandardNodeMaterial, BoxGeometry } = await import('three/webgpu')
    const { game, vfx, scene } = await sameStage()
    const material = new MeshStandardNodeMaterial()
    const mesh = new Mesh(new BoxGeometry(), material)
    scene.add(mesh)
    const ghosts = vfx.gpu!.ghosts
    vfx.prepare(mesh)
    expect(mesh.material).not.toBe(material)
    game.advance(0.5)
    expect(mesh.material).toBe(material)
    expect(ghosts.count).toBe(0)

    const fx = vfx.spawn({ at: at(), seconds: 1 })
    for (let i = 0; i < 80; i++) fx.ghost(mesh, { seconds: 0.3 })
    expect(ghosts.count).toBeLessThanOrEqual(48)
    let done = 0
    fx.dissolve(mesh, { seconds: 0.4, done: () => done++ })
    game.advance(0.6)
    expect(ghosts.count).toBe(0)
    expect(done).toBe(1)
    expect(mesh.visible).toBe(false)
    expect(mesh.material).toBe(material)
    // Coming back shows it again.
    fx.dissolve(mesh, {
      seconds: 0.2,
      amount: [
        [0, 1],
        [1, 0],
      ],
    })
    game.advance(0.4)
    expect(mesh.visible).toBe(true)
  })

  it('dissolves things made of several materials, and leaves hidden parts hidden', async () => {
    const { BoxGeometry, Group, Mesh, MeshStandardNodeMaterial } = await import('three/webgpu')
    const { game, vfx, scene } = await sameStage()
    const [wood, iron] = [new MeshStandardNodeMaterial(), new MeshStandardNodeMaterial()]
    const both = [wood, iron]
    const sword = new Mesh(new BoxGeometry(), both)
    const far = new Mesh(new BoxGeometry(), wood)
    far.visible = false
    const body = new Group()
    body.add(sword, far)
    scene.add(body)
    const fx = vfx.spawn({ at: at(), seconds: 3 })
    fx.ghost(body, { seconds: 0.2 })
    expect(vfx.gpu!.ghosts.count).toBe(1)
    fx.dissolve(body, { seconds: 0.2 })
    expect(sword.material).not.toBe(both)
    expect(sword.material).toHaveLength(2)
    expect(far.visible).toBe(false)
    game.advance(0.3)
    expect(sword.material).toBe(both)
    expect(sword.visible).toBe(false)
    expect(far.visible).toBe(false)
    body.removeFromParent()
  })

  it('copies the pose of a skinned character, before and after it has been drawn', async () => {
    const { Bone, BoxGeometry, Float32BufferAttribute, MeshStandardNodeMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute } =
      await import('three/webgpu')
    const { game, vfx, scene } = await sameStage()
    const bones = [new Bone(), new Bone(), new Bone()]
    bones[0].add(bones[1])
    bones[1].add(bones[2])
    const geometry = new BoxGeometry()
    const points = geometry.attributes.position.count
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(points * 4), 4))
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(new Float32Array(points * 4), 4))
    const mesh = new SkinnedMesh(geometry, new MeshStandardNodeMaterial())
    mesh.add(bones[0])
    mesh.bind(new Skeleton(bones))
    scene.add(mesh)
    const fx = vfx.spawn({ at: at(), seconds: 5 })
    const real = bones.length * 16
    const pose = () => [...(mesh.skeleton.boneMatrices as Float32Array).subarray(0, real)]
    const ghost = () => scene.children.filter((c) => c.name === 'vfx:ghost' && c.visible).at(-1) as InstanceType<typeof SkinnedMesh>
    const look = () => [...(ghost().skeleton.boneMatrices as Float32Array).subarray(0, real)]

    bones[1].position.x = 1
    fx.ghost(mesh, { seconds: 0.1 })
    expect(look()).toEqual(pose())
    game.advance(0.2)
    // Drawing pads the matrices to fill a texture.
    mesh.skeleton.computeBoneTexture()
    expect(mesh.skeleton.boneMatrices!.length).toBeGreaterThan(real)
    for (const x of [2, 3]) {
      bones[1].position.x = x
      fx.ghost(mesh, { seconds: 0.1 })
      expect(look()).toEqual(pose())
      expect(look()[16 + 12]).toBe(x)
      const { skeleton } = ghost()
      if (!skeleton.boneTexture) skeleton.computeBoneTexture()
      game.advance(0.2)
    }
    // The ghost keeps its pose while the character moves on.
    fx.ghost(mesh, { seconds: 1 })
    const taken = look()
    bones[1].position.x = 9
    mesh.updateMatrixWorld(true)
    mesh.skeleton.update()
    expect(look()).toEqual(taken)
    mesh.removeFromParent()
  })
})
