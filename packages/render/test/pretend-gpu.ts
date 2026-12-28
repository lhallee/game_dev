/**
 * A WebGPU device that draws nothing, but remembers what it was asked to
 * compile and what its buffers hold. It runs the whole renderer in Node, to
 * count shaders, check uploads, and time the JavaScript around them.
 */
export interface PretendGpu {
  /** Every distinct shader, by its source. */
  readonly shaders: Set<string>
  /** Labels of the render and compute pipelines made, in order. */
  readonly pipelines: string[]
  /** Pipelines that some devices would refuse, and why. */
  readonly refused: string[]
  readonly draws: { count: number }
  /** In the order they were made. */
  readonly buffers: { label: string; bytes: Uint8Array }[]
  readonly writes: { count: number }
  canvas: HTMLCanvasElement
}

/** Something that has every method, each returning something like it. */
const anything = (own: Record<string, unknown> = {}): any =>
  new Proxy(own, { get: (o, k) => (k in o ? o[k as string] : k === 'then' || typeof k === 'symbol' ? undefined : () => anything()) })

/** What a device may refuse to go beyond, for each shader stage. */
const LIMITS = { storage: 8, uniform: 12, texture: 16, sampler: 16, 'storage texture': 4 }
const STAGES = ['vertex', 'fragment', 'compute']

type VertexBuffer = { attributes: { shaderLocation: number; format: string }[] }
type Entry = { visibility: number; buffer?: { type?: string }; texture?: object; sampler?: object; storageTexture?: object }

const kindOf = (e: Entry): keyof typeof LIMITS =>
  e.buffer
    ? e.buffer.type?.includes('storage')
      ? 'storage'
      : 'uniform'
    : e.texture
      ? 'texture'
      : e.sampler
        ? 'sampler'
        : 'storage texture'

/** Takes every brush stroke and stays blank. */
class PretendCanvas {
  width: number
  height: number
  constructor(width: number, height: number) {
    this.width = width
    this.height = height
  }
  getContext() {
    return anything({ getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) })
  }
}

const flags = (...names: string[]) => Object.fromEntries(names.map((n, i) => [n, 1 << i]))

export function pretendGpu(width = 1280, height = 720): PretendGpu {
  const shaders = new Set<string>()
  const pipelines: string[] = []
  const refused: string[] = []
  const draws = { count: 0 }
  const buffers: PretendGpu['buffers'] = []
  const writes = { count: 0 }
  const buffer = ({ size, label = '' }: { size: number; label?: string }) => {
    const bytes = new Uint8Array(size)
    buffers.push({ label, bytes })
    return anything({
      size,
      bytes,
      getMappedRange: () => bytes.buffer,
      mapAsync: async () => {},
      unmap: () => {},
      destroy: () => {},
    })
  }
  /** As in the standard, a typed array counts `from` and `count` in its own items. */
  const writeBuffer = (to: { bytes: Uint8Array }, at: number, data: ArrayBuffer | ArrayBufferView, from = 0, count?: number) => {
    const view = ArrayBuffer.isView(data) ? data : new Uint8Array(data)
    const item = 'BYTES_PER_ELEMENT' in view ? (view.BYTES_PER_ELEMENT as number) : 1
    const start = from * item
    const length = count === undefined ? view.byteLength - start : count * item
    if (length % 4 || at % 4 || at + length > to.bytes.length)
      throw new Error(`writeBuffer: ${length} bytes at ${at} don't fit ${to.bytes.length}`)
    to.bytes.set(new Uint8Array(view.buffer, view.byteOffset + start, length), at)
    writes.count++
  }
  const drawn = () => {
    draws.count++
  }
  const pass = () => anything({ draw: drawn, drawIndexed: drawn, drawIndirect: drawn, drawIndexedIndirect: drawn })
  const pipeline = (d: {
    label?: string
    layout?: { entries?: Entry[] }
    vertex?: { module: { code: string }; buffers?: VertexBuffer[] }
  }) => {
    pipelines.push(d.label ?? '')
    const complain = (n: number, what: string, most: number) => {
      if (n > most) refused.push(`${d.label}: ${n} ${what}, and only ${most} are certain`)
    }
    const buffers = d.vertex?.buffers ?? []
    complain(buffers.length, 'vertex buffers', 8)
    const formats = new Map(buffers.flatMap((b) => b.attributes.map((a) => [a.shaderLocation, a.format])))
    const inputs = d.vertex?.module.code.match(/@vertex\s+fn main\(([^{]*)/)?.[1] ?? ''
    for (const [, at, name, type] of inputs.matchAll(/@location\(\s*(\d+)\s*\)\s*(\w+)\s*:\s*([\w<>]+)/g)) {
      const format = formats.get(Number(at))
      const wanted = type.includes('u32') ? /^uint/ : type.includes('i32') ? /^sint/ : /^(float|unorm|snorm)/
      if (!format || !wanted.test(format)) refused.push(`${d.label}: ${name} is ${type} in the shader and ${format} in its buffer`)
    }
    STAGES.forEach((stage, i) => {
      const entries = (d.layout?.entries ?? []).filter((e) => e.visibility & (1 << i))
      for (const [kind, most] of Object.entries(LIMITS))
        complain(entries.filter((e) => kindOf(e) === kind).length, `${kind} bindings in the ${stage} stage`, most)
    })
    return anything({ getBindGroupLayout: () => anything() })
  }
  const device = anything({
    features: new Set(['core-features-and-limits', 'float32-filterable', 'rg11b10ufloat-renderable', 'depth32float-stencil8']),
    limits: new Proxy({}, { get: (_, k) => (String(k).startsWith('min') ? 256 : String(k).includes('Size') ? 2 ** 31 : 65536) }),
    lost: new Promise(() => {}),
    queue: anything({ onSubmittedWorkDone: async () => {}, writeBuffer }),
    createBuffer: buffer,
    createTexture: (d: { size: unknown; format: string }) => anything({ ...d, createView: () => anything() }),
    createShaderModule: ({ code }: { code: string }) => {
      shaders.add(code)
      return anything({ code, getCompilationInfo: async () => ({ messages: [] }) })
    },
    createBindGroupLayout: (d: { entries: Entry[] }) => anything({ entries: [...d.entries] }),
    createPipelineLayout: (d: { bindGroupLayouts: { entries: Entry[] }[] }) =>
      anything({ entries: d.bindGroupLayouts.flatMap((l) => l.entries) }),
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
    OffscreenCanvas: PretendCanvas,
    GPURenderBundleEncoder: class {},
    requestAnimationFrame: (f: (t: number) => void) => setTimeout(() => f(performance.now()), 4),
    cancelAnimationFrame: clearTimeout,
    GPUShaderStage: flags('VERTEX', 'FRAGMENT', 'COMPUTE'),
    GPUBufferUsage: flags(
      'MAP_READ',
      'MAP_WRITE',
      'COPY_SRC',
      'COPY_DST',
      'INDEX',
      'VERTEX',
      'UNIFORM',
      'STORAGE',
      'INDIRECT',
      'QUERY_RESOLVE',
    ),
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
  return { shaders, pipelines, refused, draws, buffers, writes, canvas }
}
