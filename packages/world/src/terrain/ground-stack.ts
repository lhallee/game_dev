import type { SurfaceMapStack } from '@gf/render'
import * as THREE from 'three/webgpu'

/**
 * A surface stack squeezed into two textures. A shader may only use sixteen,
 * and the ground needs nearly all of them. Fewer reads make it faster as well.
 */
export interface GroundStack {
  readonly names: readonly string[]
  /** Color as a share of `COLOR_RANGE` times the layer's average color, and height in alpha. */
  readonly color: THREE.Texture
  /** Slant along U and V, roughness, and occlusion. */
  readonly shape: THREE.Texture
  dispose(): void
}

/** The brightest speck that can be stored, relative to its surface's average color. */
export const COLOR_RANGE = 4

const SHADER = /* wgsl */ `
@group(0) @binding(0) var albedo: texture_2d<f32>;
@group(0) @binding(1) var normal: texture_2d<f32>;
@group(0) @binding(2) var orm: texture_2d<f32>;
/** The layer's smallest mip level, which is its average. */
@group(0) @binding(3) var mean: texture_2d<f32>;

@vertex fn corner(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2 - 1, 0, 1);
}

struct Packed { @location(0) color: vec4f, @location(1) shape: vec4f }

@fragment fn squeeze(@builtin(position) p: vec4f) -> Packed {
  let at = vec2i(p.xy);
  let n = textureLoad(normal, at, 0);
  let o = textureLoad(orm, at, 0);
  let average = max(textureLoad(mean, vec2i(0), 0).rgb, vec3f(0.012));
  return Packed(vec4f(textureLoad(albedo, at, 0).rgb / average / ${COLOR_RANGE}, o.a), vec4f(n.xy, o.g, o.r));
}
`

export function groundStack(renderer: THREE.WebGPURenderer, from: SurfaceMapStack): GroundStack {
  const backend = renderer.backend as unknown as { device: GPUDevice; get(t: THREE.Texture): { texture: GPUTexture } }
  const { device } = backend
  const source = [from.albedo, from.normal, from.orm].map((t) => backend.get(t).texture)
  const { width, depthOrArrayLayers: layers, mipLevelCount: levels } = source[0]
  const rt = new THREE.RenderTarget(width, width, {
    count: 2,
    depth: layers,
    depthBuffer: false,
    generateMipmaps: true,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearMipmapLinearFilter,
    type: THREE.UnsignedByteType,
    anisotropy: 8,
  })
  const [color, shape] = rt.textures
  color.colorSpace = THREE.SRGBColorSpace
  for (const t of rt.textures) t.wrapS = t.wrapT = THREE.RepeatWrapping
  color.name = 'ground color'
  shape.name = 'ground shape'
  renderer.initRenderTarget(rt)
  const target = rt.textures.map((t) => backend.get(t).texture)

  const module = device.createShaderModule({ code: SHADER })
  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module },
    fragment: { module, targets: target.map((t) => ({ format: t.format })) },
  })
  const view = (t: GPUTexture, baseArrayLayer: number, baseMipLevel: number) =>
    t.createView({ dimension: '2d', baseArrayLayer, arrayLayerCount: 1, baseMipLevel, mipLevelCount: 1 })
  const encoder = device.createCommandEncoder({ label: 'ground stack' })
  // Each mip level is copied rather than made again, so the averages stay exact.
  for (let layer = 0; layer < layers; layer++)
    for (let mip = 0; mip < Math.min(levels, target[0].mipLevelCount); mip++) {
      const pass = encoder.beginRenderPass({
        colorAttachments: target.map((t) => ({ view: view(t, layer, mip), loadOp: 'clear' as const, storeOp: 'store' as const })),
      })
      pass.setPipeline(pipeline)
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [...source.map((t) => view(t, layer, mip)), view(source[0], layer, levels - 1)].map((resource, binding) => ({
            binding,
            resource,
          })),
        }),
      )
      pass.draw(3)
      pass.end()
    }
  device.queue.submit([encoder.finish()])
  return { names: from.names, color, shape, dispose: () => rt.dispose() }
}
