import { CAST, defineCharacter } from '@gf/anim'

/**
 * People who look like nobody else. Everyone in the story whose `role` or id
 * has no entry here wears a ready-made look from @gf/anim.
 *
 *   node --import ./games/starter/src/looks.ts packages/anim/tools/preview.ts .shots/edda.png edda
 */
export const edda = defineCharacter({
  ...CAST.elder,
  id: 'edda',
  body: { age: 71, figure: 0.75, weight: 0.05 },
  skin: 'fair',
  face: {
    eyes: { color: '#5b7a86', shape: 'narrow', size: 0.86 },
    brows: { thick: 0.8, color: '#b9b2a8' },
    mouth: { curve: 0.25 },
    lines: 1,
  },
  hair: { color: '#dcd8d2', bangs: 'none', sides: 'short', tie: 'bun', back: 'none', ribbon: '#8f3b2e' },
  outfit: [
    { wear: 'trousers', color: '#4a4038', of: 'wool', fit: 0.4 },
    { wear: 'top', color: '#ddd2bb', of: 'linen', length: 'hip', fit: 0.3, neck: 'high', sleeves: { fit: 0.4 } },
    { wear: 'skirt', color: '#5a3b46', of: 'wool', length: 'ankle', folds: 9 },
    { wear: 'skirt', apron: true, color: '#e8dfcb', of: 'linen', length: 'calf' },
    { wear: 'belt', color: '#6b4a30', of: 'leather', pouches: 2 },
    { wear: 'boots', color: '#3f2d22', height: 0.4 },
    // A shawl is a short cloak, closed in front.
    {
      wear: 'cloak',
      color: '#8f3b2e',
      of: 'wool',
      length: 'waist',
      wrap: 0.97,
      folds: 7,
      collar: 'fur',
      collarColor: '#7a3126',
      clasp: '#c99a4a',
    },
  ],
  manner: 'old',
})
