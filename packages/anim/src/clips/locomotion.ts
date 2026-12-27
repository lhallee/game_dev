import { defineClip } from '../clip/clip.ts'
import { cycleTime, gaitPose } from '../clip/gait.ts'

/** Speeds the ready-made cycles are made for, in m/s. */
export const PACE = { walk: 1.4, jog: 3.2, run: 5.6, sprint: 9.2 } as const

for (const [name, speed] of Object.entries(PACE)) {
  const length = cycleTime(speed)
  defineClip({
    name,
    length,
    loop: true,
    cycle: (t) => gaitPose(speed, t),
    events: [
      [0, 'step-right'],
      [length / 2, 'step-left'],
    ],
  })
}
