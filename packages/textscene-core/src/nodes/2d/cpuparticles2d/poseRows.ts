import { PARTICLE_COLOR_OFFSET, PARTICLE_CUSTOM_OFFSET } from '../../shared/particles3d/particleBuffer';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';
import type { RenderedParticle } from './simulate';

/**
 * Each slot as a particle row, as `_update_internal` writes the multimesh (cpu_particles_2d.cpp:1196).
 * @perFrame
 */
export function writePoseRows(slots: readonly RenderedParticle[], rows: Float32Array): void {
  for (let slot = 0; slot < slots.length; slot++) {
    const { transform: t, color, custom, active } = slots[slot]!;
    const at = slot * PARTICLE_INSTANCE_FLOATS;
    rows[at] = active ? t.a : 0;
    rows[at + 1] = active ? t.c : 0;
    rows[at + 2] = 0;
    rows[at + 3] = active ? t.tx : 0;
    rows[at + 4] = active ? t.b : 0;
    rows[at + 5] = active ? t.d : 0;
    rows[at + 6] = 0;
    rows[at + 7] = active ? t.ty : 0;
    rows[at + PARTICLE_COLOR_OFFSET] = color.r;
    rows[at + PARTICLE_COLOR_OFFSET + 1] = color.g;
    rows[at + PARTICLE_COLOR_OFFSET + 2] = color.b;
    rows[at + PARTICLE_COLOR_OFFSET + 3] = color.a;
    for (let lane = 0; lane < 4; lane++) rows[at + PARTICLE_CUSTOM_OFFSET + lane] = custom[lane]!;
  }
}
