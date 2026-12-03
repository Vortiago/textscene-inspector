/**
 * The pose a GPUParticles3D freezes at: the particles after the seconds the first frame spends
 * (`particles_storage.cpp:1542-1563`), as the shared particle buffer in node space. Pure: no
 * THREE and no React.
 *
 * Derived from Godot Engine (`servers/rendering/renderer_rd/storage_rd/particles_storage.cpp` and `servers/rendering/renderer_rd/shaders/particles_copy.glsl`), used
 * under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 *   Permission is hereby granted, free of charge, to any person obtaining
 *   a copy of this software and associated documentation files (the
 *   "Software"), to deal in the Software without restriction, including
 *   without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to
 *   permit persons to whom the Software is furnished to do so, subject to
 *   the following conditions:
 *
 *   The above copyright notice and this permission notice shall be
 *   included in all copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
 *   EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 *   MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 *   IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
 *   CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
 *   TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 *   SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * See THIRD-PARTY-NOTICES.md.
 */

import { storedReal as f } from '../../../godot/math/real.js';
import {
  affineInverseTransform3D,
  identityTransform3D,
  multiplyTransform3D,
  type Transform3D,
} from '../../../godot/math/transform3d';
import { DEFAULT_PREVIEW_SEED, settleFrameTime, settleSeconds } from '../cpuparticles/process';
import { settleStepCount } from './settleLoop';
import {
  PARTICLE_COLOR_OFFSET,
  PARTICLE_CUSTOM_OFFSET,
  PARTICLE_FLOATS,
  writeTransformRows,
} from '../particles3d/particleBuffer';
import { EmissionShape } from '../../../godot/scene/particles3d';
import { birthParticle, type BirthContext } from './birth';
import type { GpuEmitter, GpuMaterial } from './emitter';
import { advanceClock, restartDelta, startClock } from './frames';
import type { Float3 } from './float3';
import { inactiveParticle, type EmissionFrame, type GpuParticle } from './particle';
import { stepContextOf, stepParticle } from './step';
import { readSection, recordStep, restartHistory, startHistory, type TrailHistory } from './trailHistory';

export interface GpuSettleInput {
  emitter: GpuEmitter;
  material: GpuMaterial;
  /** The node's global transform: where a world-space particle starts. */
  emissionTransform: Transform3D;
  /** Set when the emitter draws trails: the settle then keeps each particle's history. */
  trail?: TrailRequest;
}

/** What a trail asks of the settle. */
export interface TrailRequest {
  /** The bind pose count, `S` (`particles_storage.cpp:645-647`): every particle draws `S` sections. */
  sections: number;
  /** `trail_lifetime`, in seconds. */
  lifetime: number;
}

/** How the rows of a settled trail are laid out. */
export interface TrailLayout {
  /** The sections of each particle: its rows are contiguous, section 0 first. */
  sections: number;
  /** The steps of history, `H`. */
  depth: number;
  /** `1 / fixed_fps` as the copy shader reads it, a float. */
  frameDelta: number;
}

export interface SettledGpuParticles {
  /**
   * The live particles in index order, each {@link PARTICLE_FLOATS} floats, in node space. With a
   * trail, each particle holds one row for each section.
   */
  buffer: Float32Array;
  /** Each row's velocity, three floats, in the space the particles simulate in (`particles.glsl` `velocity`). */
  velocity: Float32Array;
  /** Null without a trail. */
  trail: TrailLayout | null;
  /** The particle index of each live particle (not each row): a settle of a thinned emitter leaves gaps. */
  indices: Int32Array;
  /** The system phase after the last step, the double the server holds (`particles_storage.cpp:845`). */
  phase: number;
}

/**
 * The seconds of settle: the authored `preprocess` as the double the node holds, else the seconds
 * that stand for `--particles`, which reach the server as a `real_t`: 1.2 s as a float takes one
 * more step than 1.2 as a double.
 */
export function gpuSettleSeconds(emitter: GpuEmitter): number {
  const seconds = settleSeconds(emitter);
  return emitter.preprocess > 0 ? seconds : f(seconds);
}

/** One settle step of an emitter that steps on the GPU, with or without a trail. */
export function gpuFrameTime(emitter: GpuEmitter, isTrailed: boolean): number {
  return isTrailed ? 1.0 / trailFps(emitter) : settleFrameTime(emitter);
}

// Trails step at 60 fps for `fixed_fps` 0 (`particles_storage.cpp:1471-1478`).
const trailFps = (emitter: GpuEmitter) => (emitter.fixedFps > 0 ? emitter.fixedFps : TRAIL_FPS);

/** The steps of history a trail keeps, `H = max(1, int(trail_lifetime * fps))` (`particles_storage.cpp:1484`). */
export function trailDepth(emitter: GpuEmitter, trail: TrailRequest): number {
  return Math.max(1, Math.trunc(trail.lifetime * trailFps(emitter)));
}

/** The pose after `seconds` of settle: {@link gpuSettleSeconds} for an emitter, or the seconds a request names. */
export function settleGpuParticles(input: GpuSettleInput, seconds: number): SettledGpuParticles {
  const { emitter, material, emissionTransform, trail } = input;
  const simulationTransform = emitter.localCoords ? identityTransform3D() : emissionTransform;
  const frame = emissionFrame(simulationTransform);
  const randomSeed = emitter.useFixedSeed ? emitter.seed : DEFAULT_PREVIEW_SEED;
  const clock = startClock(emitter);
  if (drawsNothing(material)) return emptyPose(clock.phase);
  const frameTime = gpuFrameTime(emitter, trail !== undefined);
  const steps = settleStepCount(seconds, frameTime);
  const depth = trail ? trailDepth(emitter, trail) : 1;
  const keptStates = Math.min(depth, steps + 1);
  const stride = particleStride(emitter.amount, steps, keptStates);
  const particles = Array.from({ length: Math.ceil(emitter.amount / stride) }, inactiveParticle);
  const history = trail ? startHistory(particles.length, depth, steps) : null;
  const birth: BirthContext = {
    simulation: material.simulation,
    emission: material.emission,
    frame,
    amount: emitter.amount,
    amountRatio: f(emitter.amountRatio),
    randomSeed,
    cycle: 0,
  };
  const step = stepContextOf(material.simulation, frame, f(emitter.lifetime));

  for (let done = 0; done < steps; done++) {
    const frameParams = advanceClock(clock, emitter, frameTime);
    birth.cycle = frameParams.cycle;
    for (let slot = 0; slot < particles.length; slot++) {
      const particle = particles[slot]!;
      const index = slot * stride;
      const restartedDelta = restartDelta(index, emitter, frameParams);
      if (restartedDelta !== undefined) {
        birthParticle(particle, index, birth);
        if (history) restartHistory(history, slot);
      }
      if (!particle.active) continue;
      stepParticle(particle, restartedDelta ?? frameParams.delta, step);
      if (history && particle.active) recordStep(history, slot, particle);
    }
  }
  const layout = trail ? { sections: trail.sections, depth, frameDelta: f(frameTime) } : null;
  return pose(particles, { stride, phase: clock.phase, simulationTransform, layout, history });
}

/**
 * The most particle steps one settle runs: about a second of main thread. Each particle depends on its
 * own index only, so a larger emitter settles every `stride`-th particle exactly and draws a thinner cloud.
 */
const MAX_PARTICLE_STEPS = 2_000_000;

/** Trails step at 60 fps when `fixed_fps` is 0. */
const TRAIL_FPS = 60;

/** The history states one settle keeps: about 25 MB. A larger trail emitter keeps every nth particle. */
const MAX_HISTORY_STATES = 250_000;

function particleStride(amount: number, steps: number, keptStates: number): number {
  const byTime = Math.ceil((amount * steps) / MAX_PARTICLE_STEPS);
  const byHistory = Math.ceil((amount * keptStates) / MAX_HISTORY_STATES);
  return Math.max(1, byTime, byHistory);
}

/** Points and directed points need the emission texture, which the previewer does not read yet. */
function drawsNothing({ emission }: GpuMaterial): boolean {
  return emission.shape === EmissionShape.POINTS || emission.shape === EmissionShape.DIRECTED_POINTS;
}

function emptyPose(phase: number): SettledGpuParticles {
  return {
    buffer: new Float32Array(0),
    velocity: new Float32Array(0),
    trail: null,
    indices: new Int32Array(0),
    phase,
  };
}

function emissionFrame({ basis_x: x, basis_y: y, basis_z: z, origin }: Transform3D): EmissionFrame {
  const column = (axis: 'x' | 'y' | 'z'): Float3 => [x[axis], y[axis], z[axis]];
  return { columns: [column('x'), column('y'), column('z')], origin: [origin.x, origin.y, origin.z] };
}

/** What {@link pose} reads of the settle. */
export interface PoseInput {
  stride: number;
  phase: number;
  /** The transform the particles simulate under: the identity for local coordinates. */
  simulationTransform: Transform3D;
  layout: TrailLayout | null;
  history: TrailHistory | null;
}

/**
 * The live particles as buffer rows in node space: a world-space particle goes back through the
 * inverse of the emission transform. A trail gives each particle a row for each of its sections.
 */
export function pose(
  particles: GpuParticle[],
  { stride, phase, simulationTransform, layout, history }: PoseInput
): SettledGpuParticles {
  const live = particles.flatMap((particle, slot) =>
    particle.active ? [{ particle, slot, index: slot * stride }] : []
  );
  const sections = layout?.sections ?? 1;
  const buffer = new Float32Array(live.length * sections * PARTICLE_FLOATS);
  const velocity = new Float32Array(live.length * sections * 3);
  const indices = new Int32Array(live.length);
  const toNode = affineInverseTransform3D(simulationTransform);
  const scratch = inactiveParticle();
  live.forEach(({ particle, slot, index }, order) => {
    indices[order] = index;
    for (let section = 0; section < sections; section++) {
      const row = order * sections + section;
      let source = particle;
      if (history) {
        readSection(history, slot, section, sections, scratch);
        source = scratch;
      }
      writeRow(buffer, velocity, row, source, toNode);
    }
  });
  return { buffer, velocity, trail: layout, indices, phase };
}

function writeRow(
  buffer: Float32Array,
  velocity: Float32Array,
  row: number,
  particle: GpuParticle,
  toNode: Transform3D
): void {
  writeTransformRows(
    buffer,
    row * PARTICLE_FLOATS,
    multiplyTransform3D(toNode, columnsToTransform(particle))
  );
  buffer.set(particle.color, row * PARTICLE_FLOATS + PARTICLE_COLOR_OFFSET);
  buffer.set(particle.custom, row * PARTICLE_FLOATS + PARTICLE_CUSTOM_OFFSET);
  velocity.set(particle.velocity, row * 3);
}

function columnsToTransform({ columns: [x, y, z], origin }: GpuParticle): Transform3D {
  return {
    basis_x: { x: x[0], y: y[0], z: z[0] },
    basis_y: { x: x[1], y: y[1], z: z[1] },
    basis_z: { x: x[2], y: y[2], z: z[2] },
    origin: { x: origin[0], y: origin[1], z: origin[2] },
  };
}
