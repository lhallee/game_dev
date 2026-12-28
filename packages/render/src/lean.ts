import * as THREE from 'three/webgpu'

/** The longest list that is compared with what was sent before. Longer ones are the bones of characters, and those always move. */
const LONGEST = 1024

type List = Float32Array | Int32Array | Uint32Array

/**
 * Send less to the graphics card. Every write costs the processor about as
 * much as a draw call. three makes one for each number that changed in a
 * uniform buffer, and sends lists again in every pass, changed or not. This
 * makes it one write for each buffer in which something changed.
 */
export function sendLess(renderer: THREE.WebGPURenderer) {
  const backend = renderer.backend as any
  if (!backend.isWebGPUBackend) return
  const write = backend.updateBinding
  /** By the buffer on the card, because a new one starts out empty. */
  const sent = new WeakMap<object, List>()
  backend.updateBinding = (binding: any) => {
    const ranges: Range[] = binding.updateRanges
    if (binding.isUniformsGroup && ranges.length > 1) {
      // Only before the first buffer of all has been here.
      ranges.push(joined(ranges))
      ranges.splice(0, ranges.length - 1)
      keepOneRange(binding)
    }
    if (!binding.isUniformsGroup && ranges.length === 0 && binding.buffer.length <= LONGEST) {
      const data: List = binding.buffer
      const to = backend.get(binding).buffer
      const was = sent.get(to)
      if (!was) sent.set(to, data.slice())
      else if (same(was, data)) return
      else was.set(data)
    }
    write.call(backend, binding)
  }
}

interface Range {
  start: number
  count: number
}

function joined(ranges: readonly Range[]): Range {
  const start = Math.min(...ranges.map((r) => r.start))
  return { start, count: Math.max(...ranges.map((r) => r.start + r.count)) - start }
}

function same(a: List, b: List): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * three notes each number that changed in a uniform buffer, in a list and a
 * set that it empties again. This changes the class of `group` to note only
 * where the first and the last of them are.
 */
function keepOneRange(group: any) {
  let kind = group
  while (kind && !Object.hasOwn(kind, 'addUniformUpdateRange')) kind = Object.getPrototypeOf(kind)
  if (!kind || kind.lean) return
  kind.lean = true
  const none: Range[] = Object.freeze([]) as any
  const lists = new WeakMap<object, Range[]>()
  kind.addUniformUpdateRange = function (this: any, { offset, itemSize }: { offset: number; itemSize: number }) {
    if (this._updateRanges.length > 0) {
      const range = this._updateRanges[0]
      const end = Math.max(range.start + range.count, offset + itemSize)
      range.start = Math.min(range.start, offset)
      range.count = end - range.start
      return
    }
    let list = lists.get(this)
    if (!list) lists.set(this, (list = [{ start: 0, count: 0 }]))
    list[0].start = offset
    list[0].count = itemSize
    this._updateRanges = list
  }
  kind.clearUpdateRanges = function (this: any) {
    this._updateRanges = none
  }
}

/**
 * Leave less garbage. For every object it draws, three asks a few questions
 * again in ways that cost memory, about 100 KB a frame in a busy scene. These
 * give the same answers.
 */
export function litterLess(renderer: THREE.WebGPURenderer) {
  // A difference between two fractions is a new number in memory, for each pair that is compared.
  renderer.setOpaqueSort((a: any, b: any) => order(a, b) || compare(a.z, b.z) || a.id - b.id)
  renderer.setTransparentSort((a: any, b: any) => order(a, b) || compare(b.z, a.z) || a.id - b.id)

  // Its own version prepares for a new attribute before it looks whether this is one.
  const attributes = (renderer as any)._attributes
  const { update } = attributes
  attributes.update = (attribute: any, type: number) => {
    const { version } = attributes.get(attribute)
    if (version !== undefined && version === attribute.version && attribute.usage !== THREE.DynamicDrawUsage) return
    update.call(attributes, attribute, type)
  }

  // It makes a list of the color formats and turns it into text, for every object, to see whether they are still the same.
  const { utils } = renderer.backend as any
  if (utils?.getCurrentColorFormats) {
    const original = utils.getCurrentColorFormats
    const known = new WeakMap<object, { textures: unknown; formats: string[] }>()
    utils.getCurrentColorFormats = (context: { textures: unknown }) => {
      let k = known.get(context)
      if (!k || k.textures !== context.textures) {
        const formats: string[] = original.call(utils, context)
        const text = formats.join()
        Object.defineProperty(formats, 'join', { value: () => text })
        known.set(context, (k = { textures: context.textures, formats }))
      }
      return k.formats
    }
  }

  // It looks through everything that hangs on this node again in every pass. That never changes, only the lights do.
  THREE.LightsNode.prototype.getCacheKey = function () {
    return this.customCacheKey()
  }
}

const compare = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0)
const order = (a: any, b: any) => compare(a.groupOrder, b.groupOrder) || compare(a.renderOrder, b.renderOrder)
