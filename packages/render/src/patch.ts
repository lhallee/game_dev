import type * as THREE from 'three/webgpu'

let scratch = new Uint8Array(4096)

/**
 * Send one rectangle of a data texture to the graphics card. Write it into the
 * texture's own array first. `needsUpdate` sends the whole texture, which is
 * megabytes a frame for a map that changes a little at a time.
 *
 * A texture that isn't on the card yet, or waits to be sent whole, takes the
 * rectangle along by itself. Not for textures with mipmaps.
 */
export function sendPatch(renderer: THREE.WebGPURenderer, texture: THREE.DataTexture, x: number, y: number, width: number, height: number) {
  const { textures, backend } = cardOf(renderer)
  const known = textures.get(texture)
  if (!known.initialized || known.version !== texture.version) return
  const image = texture.image as { data: ArrayBufferView & { length: number }; width: number; height: number }
  const { buffer, byteOffset, byteLength } = image.data
  const texel = byteLength / (image.width * image.height)
  const row = width * texel
  if (scratch.length < row * height) scratch = new Uint8Array(row * height)
  const from = new Uint8Array(buffer, byteOffset, byteLength)
  for (let j = 0; j < height; j++) {
    const at = ((y + j) * image.width + x) * texel
    for (let i = 0; i < row; i++) scratch[j * row + i] = from[at + i]
  }
  backend.device.queue.writeTexture(
    { texture: backend.get(texture).texture, origin: [x, y] },
    scratch,
    { bytesPerRow: row, rowsPerImage: height },
    [width, height],
  )
}

/** What three keeps about textures on the card. */
interface Card {
  textures: { get(t: THREE.Texture): { initialized?: boolean; version?: number } }
  backend: { device: GPUDevice; get(t: THREE.Texture): { texture: GPUTexture } }
}
const cardOf = (r: THREE.WebGPURenderer): Card => {
  const { _textures, backend } = r as unknown as { _textures: Card['textures']; backend: Card['backend'] }
  return { textures: _textures, backend }
}
