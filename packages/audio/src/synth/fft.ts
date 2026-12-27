/** In-place radix-2 FFT. Lengths must be powers of two. */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const a = re[i]
      re[i] = re[j]
      re[j] = a
      const b = im[i]
      im[i] = im[j]
      im[j] = b
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k
        const b = a + len / 2
        const xr = re[b] * cr - im[b] * ci
        const xi = re[b] * ci + im[b] * cr
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
        const t = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = t
      }
    }
  }
}

/** Power spectrum of a windowed frame, `size / 2` bins. */
export function spectrum(x: Float32Array, start: number, size: number, out = new Float64Array(size / 2)): Float64Array {
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let i = 0; i < size; i++) {
    const v = x[start + i] ?? 0
    re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)))
  }
  fft(re, im)
  const norm = 4 / (size * size) / 0.375
  for (let k = 0; k < size / 2; k++) out[k] = (re[k] * re[k] + im[k] * im[k]) * norm
  return out
}
