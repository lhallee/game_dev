import { allBeds, allScores, allSounds, audioModule } from '@gf/audio'
import { demo } from '../demo.ts'
import { ambiencePanel } from './lib/audio-ambience.ts'
import { CSS, h } from './lib/audio-controls.ts'
import { musicPanel } from './lib/audio-music.ts'
import { soundsPanel } from './lib/audio-sounds.ts'

export default demo({
  title: 'Audio',
  about: 'Sound effects, adaptive music, ambience, and voices, all made by code. Everything can be replaced by recordings.',
  techniques: ['audio'],
  render: { bare: true },
  shotAt: 0.1,
  async setup({ game, render }) {
    // This page covers the whole view, so don't spend the graphics card on what's behind it.
    render.canvas.style.cssText = 'width: 16px; height: 16px'
    // Nothing plays until someone presses a button here, so the parts that act on their own are off.
    await game.use(audioModule({ director: false, map: false, body: false, workers: 2 }))
    const audio = game.service('audio')
    document.head.append(h('style', {}, CSS))

    const sounds = soundsPanel(audio)
    const music = musicPanel(audio)
    const ambience = ambiencePanel(audio)

    const hint = h(
      'p',
      { className: 'soft grow' },
      `${allSounds().length} sounds, ${allScores().length} scores, and ${allBeds().length} layers of ambience, computed when they are needed.`,
    )
    const meter = h('canvas', { 'aria-hidden': 'true' })
    const toggle = (label: string, title: string, set: (on: boolean) => void) => {
      const b = h('button', { type: 'button', title, 'aria-pressed': 'false' }, label)
      b.addEventListener('click', () => {
        const on = b.getAttribute('aria-pressed') !== 'true'
        b.setAttribute('aria-pressed', String(on))
        set(on)
      })
      return b
    }
    const quiet = toggle('Night listening', 'Brings loud and quiet closer together', (on) => {
      if (audio.mixer) audio.mixer.gentle = on
    })
    const mono = toggle('Mono', 'The same sound in both ears', (on) => {
      if (audio.mixer) audio.mixer.mono = on
    })
    document
      .getElementById('ui')
      ?.append(
        h(
          'div',
          { className: 'au' },
          h('header', {}, h('h1', {}, 'Audio'), hint, meter, quiet, mono),
          h('main', {}, sounds.el, music.el, ambience.el),
        ),
      )

    let analyser: AnalyserNode | null = null
    let samples = new Float32Array(0)
    audio.whenUnlocked(() => {
      const m = audio.mixer
      if (!m) return
      analyser = new AnalyserNode(m.ctx, { fftSize: 1024 })
      samples = new Float32Array(analyser.fftSize)
      m.output.connect(analyser)
    })
    let level = 0
    game.system('update', 990, 'gallery:audio', () => {
      sounds.update()
      music.update()
      if (!analyser) return
      analyser.getFloatTimeDomainData(samples)
      let peak = 0
      for (const v of samples) peak = Math.max(peak, Math.abs(v))
      level = Math.max(peak, level * Math.exp(-6 * game.time.realDt))
      const g = meter.getContext('2d')
      if (!g) return
      const { width, height } = meter
      g.clearRect(0, 0, width, height)
      // From -60 dB on the left to 0 dB on the right.
      const at = Math.max(0, 1 + Math.log10(level + 1e-6) / 3)
      for (let i = 0; i < 40; i++) {
        g.fillStyle = i / 40 < at ? (i > 36 ? '#ff5a4a' : i > 30 ? '#fcd678' : '#f6883c') : '#1b1f33'
        g.fillRect((i * width) / 40, height * 0.25, width / 40 - 2, height * 0.5)
      }
    })

    music.start()
    ambience.start()
    // Pictures appear one by one as they are computed. A screenshot waits for all of them.
    const drawn = sounds.start()
    if (new URLSearchParams(location.search).has('shot')) await drawn
  },
})
