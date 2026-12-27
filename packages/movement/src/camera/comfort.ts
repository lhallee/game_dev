import { tune } from '@gf/core'

/** What players may adjust. The settings menu writes these, and `motion` 0 removes every movement that isn't needed to play. */
export const comfort = tune('camera.comfort', {
  /** Field of view as settings menus count it. */
  fov: 70,
  distance: 1,
  /** Shake and kicks, 0..1. */
  shake: 1,
  /** Speed widening, leaning, dips, and handheld sway, 0..1. */
  motion: 1,
  /** How strongly the camera swings back behind the character on gamepad and touch, 0..1. */
  follow: 0.5,
  /** 'left', 'center', or 'right'. */
  shoulder: 'right',
})
