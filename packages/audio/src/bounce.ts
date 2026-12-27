import { Game, type GameModule, MemoryStorage } from '@gf/core'
import { type AudioModuleOptions, audioModule, type GameAudio } from './module.ts'

export interface BounceOptions extends AudioModuleOptions {
  /** How much to record. */
  seconds: number
  /** Things to do along the way: `[[2, (audio) => audio.play('fire/impact')]]`. */
  at?: readonly (readonly [seconds: number, act: (audio: GameAudio, game: Game) => void])[]
  modules?: GameModule[]
}

/**
 * Record the whole engine faster than real time: voices, space, echo, music,
 * ducking, limiter, everything. For checking a mix, and for exporting music.
 * Runs in a browser, but needs no click and makes no sound.
 */
export async function bounce(o: BounceOptions): Promise<{ channels: [Float32Array, Float32Array]; rate: number; audio: GameAudio }> {
  const rate = 48000
  const fps = 60
  const ctx = new OfflineAudioContext(2, Math.ceil(o.seconds * rate), rate)
  const game = new Game({ id: 'bounce', storage: new MemoryStorage() })
  await game.use(...(o.modules ?? []), audioModule({ ...o, context: ctx }))
  const audio = game.service('audio')
  const todo = [...(o.at ?? [])].sort((a, b) => a[0] - b[0])
  // The recording must not outrun the threads that make its sounds.
  const settle = async () => {
    await null
    while (audio.bank.pending > 0) await new Promise((r) => setTimeout(r, 2))
    for (let i = 0; i < 4; i++) await null
  }
  const frame = async (t: number) => {
    while (todo.length > 0 && todo[0][0] <= t) todo.shift()?.[1](audio, game)
    game.tick(1 / fps)
    await settle()
  }
  await frame(0)
  for (let k = 1; k / fps < o.seconds; k++)
    ctx.suspend(k / fps).then(async () => {
      await frame(k / fps)
      ctx.resume()
    })
  const b = await ctx.startRendering()
  return { channels: [b.getChannelData(0), b.getChannelData(1)], rate, audio }
}
