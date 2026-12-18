import { EMISSION_CAPTURED } from '../template/loweredTemplates.js';
import type { ParticleLayout } from './transpileParticles.js';
import { PARTICLE_EMISSION_MEMBERS } from '../../godot/rendering/particleFlags.js';

/** The emissions a parent's step appends to its sub-emitter's buffer, in `ParticleEmission` elements. */
export interface ParticleEmissions {
  readonly words: Uint32Array;
  readonly count: number;
}

export const NO_EMISSIONS: ParticleEmissions = { words: new Uint32Array(0), count: 0 };

/** One call of `emit_subparticle` a capture round read: the particle's index and its emission element. */
export interface CapturedEmission {
  readonly particle: number;
  readonly element: Uint32Array;
}

/** Each particle of one capture round that emitted, in particle order, read from its head element. */
export function capturedEmissions(
  elements: Uint32Array,
  particle: ParticleLayout,
  emission: ParticleLayout,
  sections: number
): CapturedEmission[] {
  const flags = particle.offsets.get('flags')!;
  // A trail gives each particle `sections` elements, and the capture writes only the head of each.
  const particleWords = particle.stride * sections;
  const captured: CapturedEmission[] = [];
  for (let start = 0; start < elements.length; start += particleWords) {
    if ((elements[start + flags]! & EMISSION_CAPTURED) === 0) continue;
    const element = new Uint32Array(emission.stride);
    for (const [member, words] of PARTICLE_EMISSION_MEMBERS) {
      const from = start + particle.offsets.get(member)!;
      element.set(elements.subarray(from, from + words), emission.offsets.get(member)!);
    }
    element[emission.offsets.get('flags')!]! &= ~EMISSION_CAPTURED;
    captured.push({ particle: start / particleWords, element });
  }
  return captured;
}

/** The rounds in order, at most `max` of them, as `atomicAdd` against `particle_max` keeps them. */
export function appendedEmissions(
  rounds: readonly (readonly CapturedEmission[])[],
  max: number
): ParticleEmissions {
  const kept = rounds
    .flat()
    .slice(0, max)
    .map(({ element }) => element);
  const stride = kept[0]?.length ?? 0;
  const words = new Uint32Array(kept.length * stride);
  kept.forEach((element, index) => words.set(element, index * stride));
  return { words, count: kept.length };
}

/** `batches` one after another, at most `max` emissions, first in first kept. */
export function concatenatedEmissions(batches: readonly ParticleEmissions[], max: number): ParticleEmissions {
  const stride = elementWords(batches);
  const count = Math.min(
    batches.reduce((sum, batch) => sum + batch.count, 0),
    max
  );
  const words = new Uint32Array(count * stride);
  let kept = 0;
  for (const batch of batches) {
    const taken = Math.min(batch.count, count - kept);
    words.set(batch.words.subarray(0, taken * stride), kept * stride);
    kept += taken;
  }
  return { words, count };
}

/** The words of one emission element, 0 when no batch holds one. */
function elementWords(batches: readonly ParticleEmissions[]): number {
  const filled = batches.find((batch) => batch.count > 0);
  return filled ? filled.words.length / filled.count : 0;
}

/** How many of each particle's calls `atomicAdd` lets in under `max`, in `appendedEmissions` order. */
export function emissionLimits(
  rounds: readonly (readonly CapturedEmission[])[],
  particles: number,
  max: number
): Uint32Array {
  const limits = new Uint32Array(particles);
  rounds
    .flat()
    .slice(0, max)
    .forEach(({ particle }) => limits[particle]!++);
  return limits;
}

/** `src_particles` as the step reads it: the count, three words of padding, then the elements. */
export function sourceBufferWords({ words, count }: ParticleEmissions): Uint32Array {
  const buffer = new Uint32Array(4 + words.length);
  buffer[0] = count;
  buffer.set(words, 4);
  return buffer;
}
