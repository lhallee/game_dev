import { lerp } from '@gf/core'
import * as THREE from 'three/webgpu'

/**
 * An art style as data. One set of materials covers everything from hard cel
 * shading to realism, because each lighting decision is a dial instead of a
 * separate material library.
 */
export interface StyleProfile {
  name: string
  /** 0 = physically smooth light falloff, 1 = two-tone cel shading. */
  cel: number
  /** Width of the light-to-shadow transition when `cel` is 1. */
  rampSoftness: number
  /** Color that unlit areas lean toward. Painters rarely use neutral shadows. */
  shadowTint: string
  /** How strongly the tint applies, 0..1. */
  shadowTintAmount: number
  /** 0 = physical highlights, 1 = crisp graphic highlights. */
  specularCel: number
  rim: { strength: number; power: number; color: string }
  /** Ink lines from depth and normal edges. Width is in pixels at 1080p. */
  outline: { width: number; color: string; opacity: number }
  grade: GradeProfile
}

/** The color treatment applied to the finished frame. */
export interface GradeProfile {
  exposure: number
  toneMap: 'agx' | 'aces' | 'soft'
  contrast: number
  saturation: number
  /** Lifts muted colors more than vivid ones. */
  vibrance: number
  /** Negative is cooler, positive is warmer. */
  temperature: number
  shadows: string
  highlights: string
  /** How strongly the shadow and highlight colors apply. */
  splitTone: number
  bloom: { strength: number; radius: number; threshold: number }
  vignette: number
  grain: number
}

const grade = (g: Partial<GradeProfile>): GradeProfile => ({
  exposure: 1,
  toneMap: 'soft',
  contrast: 1,
  saturation: 1,
  vibrance: 0,
  temperature: 0,
  shadows: '#3a4a78',
  highlights: '#ffe9c4',
  splitTone: 0.15,
  bloom: { strength: 0.35, radius: 0.6, threshold: 1.6 },
  vignette: 0.18,
  grain: 0.015,
  ...g,
})

const hex = (a: string, b: string, t: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`

/** Blend two grades, for fading from one look to another. The tone curve switches halfway. */
export function mixGrades(a: GradeProfile, b: GradeProfile, t: number): GradeProfile {
  const num = (k: 'exposure' | 'contrast' | 'saturation' | 'vibrance' | 'temperature' | 'splitTone' | 'vignette' | 'grain') =>
    lerp(a[k], b[k], t)
  return {
    exposure: num('exposure'),
    toneMap: t < 0.5 ? a.toneMap : b.toneMap,
    contrast: num('contrast'),
    saturation: num('saturation'),
    vibrance: num('vibrance'),
    temperature: num('temperature'),
    shadows: hex(a.shadows, b.shadows, t),
    highlights: hex(a.highlights, b.highlights, t),
    splitTone: num('splitTone'),
    bloom: {
      strength: lerp(a.bloom.strength, b.bloom.strength, t),
      radius: lerp(a.bloom.radius, b.bloom.radius, t),
      threshold: lerp(a.bloom.threshold, b.bloom.threshold, t),
    },
    vignette: num('vignette'),
    grain: num('grain'),
  }
}

export const styles = {
  /** Soft-edged light, colored shadows, and rich midtones. The default: close to a film background painting. */
  painterly: {
    name: 'painterly',
    cel: 0.55,
    rampSoftness: 0.35,
    shadowTint: '#5a6fae',
    shadowTintAmount: 0.35,
    specularCel: 0.5,
    rim: { strength: 0.55, power: 3.2, color: '#fff3dc' },
    outline: { width: 0, color: '#1c1f33', opacity: 0 },
    grade: grade({ contrast: 1.06, saturation: 1.08, vibrance: 0.18 }),
  },
  /** Two-tone shading with ink lines. */
  cel: {
    name: 'cel',
    cel: 1,
    rampSoftness: 0.05,
    shadowTint: '#5560a8',
    shadowTintAmount: 0.5,
    specularCel: 1,
    rim: { strength: 0.8, power: 4, color: '#ffffff' },
    outline: { width: 1.4, color: '#20233a', opacity: 0.85 },
    grade: grade({ saturation: 1.12, vibrance: 0.2, vignette: 0.08, grain: 0 }),
  },
  /** Physically based light and restrained color. */
  realistic: {
    name: 'realistic',
    cel: 0,
    rampSoftness: 1,
    shadowTint: '#8090b0',
    shadowTintAmount: 0,
    specularCel: 0,
    rim: { strength: 0, power: 3, color: '#ffffff' },
    outline: { width: 0, color: '#000000', opacity: 0 },
    grade: grade({ toneMap: 'agx', contrast: 1.08, saturation: 1.05, splitTone: 0.06, vignette: 0.22, grain: 0.025 }),
  },
} satisfies Record<string, StyleProfile>

export type StyleName = keyof typeof styles
