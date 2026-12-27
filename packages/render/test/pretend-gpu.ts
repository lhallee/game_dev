/**
 * A WebGPU device that draws nothing and remembers what it was asked to
 * compile. It runs the whole renderer in Node, to count shaders and to time
 * the JavaScript around them.
 */
export interface PretendGpu {
  /** Every distinct shader, by its source. */
  readonly shaders: Set<string>
  /** Labels of the render and compute pipelines made, in order. */
  readonly pipelines: string[]
  readonly draws: { count: number }
  canvas: HTMLCanvasElement
}

/** Something that has every method, each returning something like it. */
const anything = (own: Record<string, unknown> = {}): any =>
  new Proxy(own, { get: (o, k) => (k in o ? o[k as string] : k === 'then' || typeof k === 'symbol' ? undefined : () => anything()) })

const flags = (...names: string[]) => Object.fromEntries(names.map((n, i) => [n, 1 << i]))

export function pretendGpu(width = 1280, height = 720): PretendGpu {
  const shaders = new Set<string>()
  const pipelines: string[] = []
  const draws = { count: 0 }
  const buffer = ({ size }: { size: number }) =>
    anything({ size, getMappedRange: (_o = 0, n = size) => new ArrayBuffer(n), mapAsync: async () => {}, unmap: () => {}, destroy: () => {} })
  const drawn = () => {
    draws.count++
  }
  const pass = () => anything({ draw: drawn, drawIndexed: drawn, drawIndirect: drawn, drawIndexedIndirect: drawn })
  const pipeline = (d: { label?: string }) => {
    pipelines.push(d.label ?? '')
    return anything({ getBindGroupLayout: () => anything() })
  }
  const device = anything({
    features: new Set(['core-features-and-limits', 'float32-filterable', 'rg11b10ufloat-renderable', 'depth32float-stencil8']),
    limits: new Proxy({}, { get: (_, k) => (String(k).startsWith('min') ? 256 : String(k).includes('Size') ? 2 ** 31 : 65536) }),
    lost: new Promise(() => {}),
    queue: anything({ onSubmittedWorkDone: async () => {} }),
    createBuffer: buffer,
    createTexture: (d: { size: unknown; format: string }) => anything({ ...d, createView: () => anything() }),
    createShaderModule: ({ code }: { code: string }) => {
      shaders.add(code)
      return anything({ getCompilationInfo: async () => ({ messages: [] }) })
    },
    createRenderPipeline: pipeline,
    createRenderPipelineAsync: async (d: { label?: string }) => pipeline(d),
    createComputePipeline: pipeline,
    createComputePipelineAsync: async (d: { label?: string }) => pipeline(d),
    createCommandEncoder: () => anything({ beginRenderPass: pass, beginComputePass: () => anything() }),
    popErrorScope: async () => null,
  })
  const gpu = {
    getPreferredCanvasFormat: () => 'bgra8unorm',
    requestAdapter: async () => anything({ features: device.features, limits: device.limits, info: {}, requestDevice: async () => device }),
  }
  Object.defineProperty(globalThis.navigator, 'gpu', { value: gpu, configurable: true })
  Object.assign(globalThis, {
    self: globalThis,
    GPURenderBundleEncoder: class {},
    requestAnimationFrame: (f: (t: number) => void) => setTimeout(() => f(performance.now()), 4),
    cancelAnimationFrame: clearTimeout,
    GPUShaderStage: flags('VERTEX', 'FRAGMENT', 'COMPUTE'),
    GPUBufferUsage: flags('MAP_READ', 'MAP_WRITE', 'COPY_SRC', 'COPY_DST', 'INDEX', 'VERTEX', 'UNIFORM', 'STORAGE', 'INDIRECT', 'QUERY_RESOLVE'),
    GPUTextureUsage: flags('COPY_SRC', 'COPY_DST', 'TEXTURE_BINDING', 'STORAGE_BINDING', 'RENDER_ATTACHMENT'),
    GPUMapMode: flags('READ', 'WRITE'),
    GPUColorWrite: { ...flags('RED', 'GREEN', 'BLUE', 'ALPHA'), ALL: 15 },
  })
  const canvas = anything({
    width,
    height,
    clientWidth: width,
    clientHeight: height,
    style: {},
    getContext: () => anything({ getCurrentTexture: () => anything({ width, height, createView: () => anything() }) }),
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
  })
  return { shaders, pipelines, draws, canvas }
}
