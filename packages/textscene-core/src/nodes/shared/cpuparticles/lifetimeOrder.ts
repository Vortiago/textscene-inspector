import { sortArray } from '../../../godot/templates/sortArray.js';

interface AgedParticle {
  readonly time: number;
}

/** Written by `orderOldestFirst` just before each sort, so the comparator builds no closure. */
let sortedParticles: readonly AgedParticle[] = [];

/**
 * Not a stable sort: Godot reorders equal ages too, and it shows where particles overlap.
 *
 * @canonical The draw order by lifetime of a CPUParticles emitter
 * @perFrame
 */
export function orderOldestFirst(order: number[], particles: readonly AgedParticle[]): void {
  for (let index = 0; index < particles.length; index++) order[index] = index;
  sortedParticles = particles;
  sortArray(order, isOlder);
}

/** `SortLifetime` (cpu_particles_2d.h:117-123, cpu_particles_3d.h:117-123). */
function isOlder(a: number, b: number): boolean {
  return sortedParticles[a]!.time > sortedParticles[b]!.time;
}
