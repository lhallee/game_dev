import { ImageSky, type Panorama, readHdr, writeHdr } from '@gf/render'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { place, traveler } from './lib/props.ts'
import { armillary, balustrade, marbleFloor, metal, pedestal } from './lib/terrace.ts'

/** Draw the panorama as a strip with a ring around the sun that was found in it. */
function strip(p: Panorama, sky: ImageSky, note: string): HTMLElement {
  const c = document.createElement('canvas')
  c.width = 720
  c.height = 200
  const g = c.getContext('2d') as CanvasRenderingContext2D
  const img = g.createImageData(c.width, c.height)
  // Skip the very top, where a flat map stretches everything.
  const top = 0.17
  const span = 0.4
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const sx = Math.floor((x / c.width) * p.width)
      const sy = Math.floor((top + (y / c.height) * span) * p.height)
      const i = (sy * p.width + sx) * 3
      for (let k = 0; k < 3; k++)
        img.data[(y * c.width + x) * 4 + k] = 255 * (1 - Math.exp(-p.data[i + k] * sky.gain * [3, 2.7, 2.5][k])) ** 0.4545
      img.data[(y * c.width + x) * 4 + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  if (sky.sun) {
    const [x, y, z] = sky.sun.direction
    const sx = (Math.atan2(z, x) / (Math.PI * 2) + 0.5) * c.width
    const sy = ((0.5 - Math.asin(y) / Math.PI - top) / span) * c.height
    for (const [ink, width] of [
      ['#14121b', 9],
      ['#ffd98a', 4],
    ] as const) {
      g.strokeStyle = ink
      g.lineWidth = width
      g.beginPath()
      g.arc(sx, sy, 20, 0, 7)
      g.stroke()
    }
  }
  const box = document.createElement('div')
  box.style.cssText =
    'position:absolute;right:28px;bottom:26px;width:310px;padding:7px 7px 6px;border-radius:9px;background:#14121bcc;box-shadow:0 8px 30px #0006;color:#efe7dc;font:12px/1.5 system-ui'
  c.style.cssText = 'position:static;width:100%;height:auto;border-radius:5px;display:block'
  const text = document.createElement('div')
  text.style.cssText = 'padding:5px 3px 0;opacity:.85'
  text.textContent = note
  box.append(c, text)
  return box
}

/** Pass `&src=<url>` to light the scene with any .hdr file. */
export default demo({
  title: 'HDRI sky',
  about: 'One panorama is the sky, the light, the fog color, and every reflection. The sun is found in the picture and casts real shadows.',
  techniques: ['hdri-sky'],
  async setup({ game, render, look }) {
    const src = new URLSearchParams(location.search).get('src')
    let file: Uint8Array
    if (src) file = new Uint8Array(await (await fetch(src)).arrayBuffer())
    else {
      // With no file at hand, photograph the built-in sky at sunset and save that as one.
      const env = render.environment
      env.sunDirection.set(-0.42, 0.12, -0.9).normalize()
      Object.assign(env.clouds, { cover: 0.47, cirrus: 1, scale: 3000 })
      env.rebuildSky()
      file = writeHdr(await render.capturePanorama(2048))
    }
    const picture = readHdr(file)
    const sky = new ImageSky(picture, { brightness: 0.5, rotation: 0 })
    render.setSky(sky)
    Object.assign(render.environment.fog, { density: 0.0002, shafts: 0.6 })
    render.environment.exposureBias = 0.2

    render.add(marbleFloor({ size: 22, tile: 1.1, roughness: 0.1 }))
    const back = balustrade(22, 7)
    back.position.z = -6.6
    render.add(back)
    for (const s of [-1, 1]) {
      const side = balustrade(16, 5)
      side.rotation.y = Math.PI / 2
      side.position.set(s * 8.6, 0, 1.2)
      render.add(side)
    }
    const sphere = armillary(1.05)
    render.add(place(pedestal(0.95, 0.62), 0.9, 0, -2.6))
    render.add(place(sphere.group, 0.9, 0.95 + 1.95, -2.6, 1, 0.5))
    const ball = new THREE.SphereGeometry(0.34, 64, 48)
    for (const [x, z, m] of [
      [-3.1, -3.9, metal('#f2f2f4', 0.02)],
      [3.7, -4.6, metal('#f0b45a', 0.12)],
    ] as const) {
      render.add(place(pedestal(0.98, 0.3), x, 0, z))
      const b = new THREE.Mesh(ball, m)
      b.castShadow = b.receiveShadow = true
      b.position.set(x, 0.98 + 0.33, z)
      render.add(b)
    }
    render.add(place(traveler('#3c5a86'), -0.95, 0, -2.2, 1, -1.0))
    game.system('update', 0, 'demo:turn', (dt) => {
      sphere.rings[0].rotation.y += dt * 0.35
    })
    const mb = (file.length / 1e6).toFixed(1)
    const deg = (r: number) => `${Math.round((r * 180) / Math.PI)}°`
    const sun = sky.sun ? `sun found ${deg(Math.asin(sky.sun.direction[1]))} up` : 'no sun in this one'
    document.getElementById('ui')?.append(strip(picture, sky, `sky.hdr, ${picture.width} × ${picture.height}, ${mb} MB, ${sun}`))
    look([-1.9, 1.5, 3.6], [0.75, 1.72, -3], 50)
  },
})
