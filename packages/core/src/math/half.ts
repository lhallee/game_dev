/**
 * Write numbers as the 16-bit floats that textures hold: `count` of them,
 * starting with `from[start]`, to `to[at]` and every `every`th place after it.
 * What is too large becomes the largest there is, 65,504. Three has a function
 * for a single number, but each call makes garbage.
 */
export function packHalf(from: Float32Array, start: number, count: number, to: Uint16Array, at = 0, every = 1) {
  const bits = new Uint32Array(from.buffer, from.byteOffset, from.length)
  for (let i = 0; i < count; i++) {
    const b = bits[start + i]
    const exponent = ((b >>> 23) & 255) - 112
    const digits = (b >>> 13) & 1023
    const size = exponent > 30 ? 0x7bff : exponent > 0 ? (exponent << 10) | digits : exponent > -10 ? (1024 | digits) >> (1 - exponent) : 0
    to[at + i * every] = ((b >>> 16) & 0x8000) | size
  }
}
