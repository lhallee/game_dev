export type QualityName = 'low' | 'medium' | 'high' | 'ultra'

/** What each quality level turns on. Every feature must look acceptable when off. */
export interface Quality {
  name: QualityName
  /** Upper bound on device pixel ratio. */
  maxPixelRatio: number
  /** Internal resolution relative to the canvas. */
  renderScale: number
  aa: 'none' | 'fxaa' | 'smaa' | 'traa'
  /** `soft` blurs shadows more the farther they fall. Its grain needs `traa`. */
  shadows: { cascades: number; mapSize: number; distance: number; soft: boolean }
  ambientOcclusion: boolean
  reflections: boolean
  /** Light that bounces between surfaces on screen. Needs `traa`. */
  globalIllumination: boolean
  volumetrics: boolean
  motionBlur: boolean
  /** Steps through the cloud layer. 0 draws a flat layer. */
  cloudSteps: number
  /** Multipliers for vegetation and grass counts, and for streaming distances. */
  density: number
  viewDistance: number
  maxParticles: number
}

export const qualityPresets: Record<QualityName, Quality> = {
  low: {
    name: 'low',
    maxPixelRatio: 1,
    renderScale: 0.75,
    aa: 'fxaa',
    shadows: { cascades: 2, mapSize: 1024, distance: 90, soft: false },
    ambientOcclusion: false,
    reflections: false,
    globalIllumination: false,
    volumetrics: false,
    motionBlur: false,
    cloudSteps: 0,
    density: 0.35,
    viewDistance: 0.6,
    maxParticles: 8192,
  },
  medium: {
    name: 'medium',
    maxPixelRatio: 1.25,
    renderScale: 1,
    aa: 'smaa',
    shadows: { cascades: 3, mapSize: 1536, distance: 160, soft: false },
    ambientOcclusion: true,
    reflections: false,
    globalIllumination: false,
    volumetrics: true,
    motionBlur: false,
    cloudSteps: 22,
    density: 0.65,
    viewDistance: 0.8,
    maxParticles: 24576,
  },
  high: {
    name: 'high',
    maxPixelRatio: 1.5,
    renderScale: 1,
    aa: 'traa',
    shadows: { cascades: 3, mapSize: 2048, distance: 260, soft: true },
    ambientOcclusion: true,
    reflections: true,
    globalIllumination: false,
    volumetrics: true,
    motionBlur: true,
    cloudSteps: 30,
    density: 1,
    viewDistance: 1,
    maxParticles: 65536,
  },
  ultra: {
    name: 'ultra',
    maxPixelRatio: 2,
    renderScale: 1,
    aa: 'traa',
    shadows: { cascades: 4, mapSize: 4096, distance: 400, soft: true },
    ambientOcclusion: true,
    reflections: true,
    globalIllumination: true,
    volumetrics: true,
    motionBlur: true,
    cloudSteps: 44,
    density: 1.4,
    viewDistance: 1.4,
    maxParticles: 131072,
  },
}
