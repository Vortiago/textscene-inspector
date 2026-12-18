/**
 * Derived from Godot Engine (`scene/2d/cpu_particles_2d.cpp`), used under the
 * MIT licence:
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

import { sampleCurve } from '../../../resources/curves/curve/sample';
import type { Curve } from '../../../resources/curves/curve/types';
import type { Gradient } from '../../../resources/textures/gradienttexture2d/types';
// The pure `Gradient::get_color_at_offset` port, so no renderer enters the import closure.
import { sampleGradientColor, storedGradient } from '../../../resources/textures/gradienttexture2d/sample';
import { GodotRandomPCG } from '../../../godot/math/randomPcg';
import type { SeedRef } from '../../shared/cpuparticles/godotRng';
import {
  pickPoint,
  previewProcessRng,
  processRandf,
  turnedByNormal,
} from '../../shared/cpuparticles/emissionPoints';
import {
  DEFAULT_PREVIEW_SEED,
  lerpParam,
  restartStep,
  sampleParam,
  settle,
  settleFrameTime,
  tintParticle,
  type ParticleCurves,
  type RestartClock,
  type RestartStep,
  type SettledEmitter,
} from '../../shared/cpuparticles/process';
import { frameSteps } from '../../shared/cpuparticles/frameSteps';
import { noFrameSteps } from '../../shared/particleSteps/fixedSteps';
import { orderScratch, sortRowsByKey, type OrderScratch } from '../../shared/gpuparticles/instanceOrder';
import { colorAt, colorCount, vector2At, vector2Count } from '../../../resources/shapes/packedElements';
import { degToRad, degToRadf, lerpf, multiplyColor, TAU } from '../../../godot/math/math.js';
import { storedColor, storedReal as f, storedTransform2D, storedVector2 } from '../../../godot/math/real.js';
import {
  TRANSFORM2D_IDENTITY,
  mutableTransform2D,
  multiplyTransform2D,
  transform2DBasisXformInto,
  transform2DXform,
  type Transform2DColumns,
} from '../../../godot/math/transform2d.js';
import type { CPUParticles2DProperties } from './types';
import type { Rgba } from '../../../godot/math/math.js';
import {
  normalizeVector2Into,
  vector2Length,
  vector2LengthSquared,
  vector2Scaled,
  type Vector2,
} from '../../../godot/math/vector.js';
import { CPUParticles2DDrawOrder, CPUParticles2DEmissionShape } from '../../../godot/scene/particles2d';
import { CPU_PARTICLES_ZERO_DELTA_FLOOR, CPUParticlesParameter } from '../../../godot/scene/cpuParticles';

/** A particle's `Transform2D`, which the process loop writes in place, as Godot's `Particle`. */
type ParticleTransform = { -readonly [K in keyof Transform2DColumns]: number };

export interface ParticleSimInput {
  props: CPUParticles2DProperties;
  curves: ParticleCurves;
  /** `scale_curve_x` and `_y`, read only with `split_scale`. */
  scaleCurves: { x: Curve | null; y: Curve | null };
  colorRamp: Gradient | null;
  colorInitialRamp: Gradient | null;
  /**
   * The emitter's canvas transform in Godot 2D pixel space, used only when
   * `local_coords` is false: Godot spawns in canvas space, and the pose stays there.
   */
  emissionTransform: Transform2DColumns;
}

/** One particle as the renderer needs it: where its quad goes, and its tint. */
export interface RenderedParticle {
  /** Item-local `Transform2D` mapping the texture quad's local corners. */
  transform: Transform2DColumns;
  /** Godot's `p.color`: sRGB, alpha included, curve, ramp and hue applied. */
  color: Rgba;
  /** Godot's `p.custom`, read as `INSTANCE_CUSTOM`: y the phase, z the flipbook frame, w the life ratio. */
  custom: [number, number, number, number];
  /** `p.time`, in seconds. The `draw_order = Lifetime` sort key. */
  age: number;
  /** The particle's index in the emitter, which is its `draw_order = Index` order. */
  index: number;
  /** False for a slot Godot draws with a zero transform (`cpu_particles_2d.cpp:1205-1207`). */
  active: boolean;
}

/** Godot's private `Particle` struct, only the fields the process loop reads. */
interface Particle {
  transform: ParticleTransform;
  color: Rgba;
  custom: [number, number, number, number];
  rotation: number;
  velocity: Vector2;
  active: boolean;
  angleRand: number;
  scaleRand: number;
  hueRotRand: number;
  animOffsetRand: number;
  startColorRand: Rgba;
  time: number;
  lifetime: number;
  baseColor: Rgba;
  seed: number;
}

/** Godot's inspector floor for `lifetime`. Its setter rejects anything lower. */
const MIN_LIFETIME = 0.01;

/** The smallest scale Godot draws: a zero-scale quad never collapses the basis. */
const MIN_SCALE = 0.00001;

/** An emitter after its settle, which steps on from there. */
export interface SettledParticles {
  readonly input: ParticleSimInput;
  readonly emitter: SettledEmitter;
  readonly state: SimState;
}

/** The emitter after its enter-tree settle, or null for one that draws nothing. */
export function settleParticles(authored: ParticleSimInput): SettledParticles | null {
  const input = storedInput(authored);
  const { props } = input;
  // `_update_internal` bails before touching the buffer when the emitter is
  // neither active nor emitting, and a scene file cannot make `active` true
  // without `emitting`.
  if (!props.emitting) return null;

  const pcount = props.amount;
  if (pcount < 1) return null;

  const lifetime = Math.max(MIN_LIFETIME, props.lifetime);
  // A global-coords emitter spawns in canvas space.
  const emissionXform = props.local_coords ? TRANSFORM2D_IDENTITY : input.emissionTransform;

  const state: SimState = {
    time: 0,
    cycle: 0,
    emitting: true,
    particles: Array.from({ length: pcount }, newParticle),
    lifetime,
    seed: (props.use_fixed_seed ? props.seed : DEFAULT_PREVIEW_SEED) >>> 0,
    rng: new GodotRandomPCG(0),
    processRng: previewProcessRng(),
    emissionXform,
    velocityXform: { ...emissionXform, tx: 0, ty: 0 },
    frameRemainder: 0,
    slots: Array.from({ length: pcount }, newSlot),
    order: orderScratch(pcount),
  };

  const emitter: SettledEmitter = {
    preprocess: props.preprocess,
    lifetime,
    oneShot: props.one_shot,
    fixedFps: props.fixed_fps,
    speedScale: props.speed_scale,
  };
  settle(emitter, (frameTime) => particlesProcess(state, input, frameTime));
  for (const delta of firstDrawSteps(emitter)) particlesProcess(state, input, delta);
  return { input, emitter, state };
}

/**
 * Steps a settled emitter through one frame of `delta` seconds; false when no step ran.
 * @perFrame
 */
export function advanceParticles({ input, emitter, state }: SettledParticles, delta: number): boolean {
  const { count, seconds, remainder } = frameSteps(emitter, state.frameRemainder, delta, frame);
  state.frameRemainder = remainder;
  for (let step = 0; step < count; step++) particlesProcess(state, input, seconds);
  return count > 0;
}

/** Written by `advanceParticles` for each frame it steps. */
const frame = noFrameSteps();

/**
 * Every particle slot in draw order, inactive ones too, valid until the next call.
 * @perFrame
 */
export function particleSlots({ input, state }: SettledParticles): readonly RenderedParticle[] {
  return collectPose(state, input.props);
}

/**
 * The input as Godot holds it: every `real_t`, `Vector2`, `Color` and `Transform2D` field stores a
 * float, and the setters round a double a scene file states (`cpu_particles_2d.h:129-174`).
 * `lifetime`, `lifetime_randomness` and `speed_scale` are doubles in Godot and stay so.
 */
function storedInput(input: ParticleSimInput): ParticleSimInput {
  const { props } = input;
  return {
    ...input,
    props: {
      ...props,
      explosiveness: f(props.explosiveness),
      randomness: f(props.randomness),
      spread: f(props.spread),
      direction: storedVector2(props.direction),
      gravity: storedVector2(props.gravity),
      emission_sphere_radius: f(props.emission_sphere_radius),
      emission_rect_extents: storedVector2(props.emission_rect_extents),
      emission_ring_radius: f(props.emission_ring_radius),
      emission_ring_inner_radius: f(props.emission_ring_inner_radius),
      color: storedColor(props.color),
      params: props.params.map((param) => ({ ...param, min: f(param.min), max: f(param.max) })),
    },
    emissionTransform: storedTransform2D(input.emissionTransform),
    colorRamp: input.colorRamp && storedGradient(input.colorRamp),
    colorInitialRamp: input.colorInitialRamp && storedGradient(input.colorInitialRamp),
  };
}

/** The first draw's steps at a zero frame delta (`cpu_particles_2d.cpp:742-761`). */
function firstDrawSteps(emitter: SettledEmitter): number[] {
  if (emitter.fixedFps <= 0) return [0];
  const frameTime = settleFrameTime(emitter);
  const steps: number[] = [];
  for (let todo = CPU_PARTICLES_ZERO_DELTA_FLOOR; todo >= frameTime; todo -= frameTime) {
    steps.push(frameTime * f(emitter.speedScale));
  }
  return steps;
}

interface SimState {
  time: number;
  cycle: number;
  emitting: boolean;
  particles: Particle[];
  lifetime: number;
  seed: number;
  rng: GodotRandomPCG;
  /** `Math::rand()` and `Math::randf()`, for the POINTS pick and the RING place: see {@link previewProcessRng}. */
  processRng: GodotRandomPCG;
  emissionXform: Transform2DColumns;
  /** `velocity_xform`: `emissionXform` without its translation, since a velocity is a direction. */
  velocityXform: Transform2DColumns;
  /** `frame_remainder`: the seconds a `fixed_fps` emitter has not stepped yet. */
  frameRemainder: number;
  /** Every slot in draw order, which `particleSlots` writes again in place. */
  slots: RenderedParticle[];
  order: OrderScratch;
}

function newParticle(): Particle {
  return {
    transform: { ...TRANSFORM2D_IDENTITY },
    color: { r: 1, g: 1, b: 1, a: 1 },
    custom: [0, 0, 0, 0],
    rotation: 0,
    velocity: { x: 0, y: 0 },
    active: false,
    angleRand: 0,
    scaleRand: 0,
    hueRotRand: 0,
    animOffsetRand: 0,
    startColorRand: { r: 1, g: 1, b: 1, a: 1 },
    time: 0,
    lifetime: 0,
    baseColor: { r: 1, g: 1, b: 1, a: 1 },
    seed: 0,
  };
}

/** Written by `writeClock` at the start of each step. */
const processClock: RestartClock = {
  pcount: 0,
  cycle: 0,
  prevTime: 0,
  time: 0,
  lifetime: 0,
  delta: 0,
  randomness: 0,
  explosiveness: 0,
  fractDelta: false,
};

/** Written by `restartStep` for each particle of a step. */
const restartSlot: RestartStep = { restart: false, localDelta: 0 };

/** The clock of one step, which each particle's restart reads. */
function writeClock(
  props: ParticleSimInput['props'],
  state: SimState,
  prevTime: number,
  delta: number
): RestartClock {
  const clock = processClock;
  clock.pcount = state.particles.length;
  clock.cycle = state.cycle;
  clock.prevTime = prevTime;
  clock.time = state.time;
  clock.lifetime = state.lifetime;
  clock.delta = delta;
  clock.randomness = props.randomness;
  clock.explosiveness = props.explosiveness;
  clock.fractDelta = props.fract_delta;
  return clock;
}

/** `CPUParticles2D::_particles_process`, given its `p_delta` with `speed_scale` already applied. */
function particlesProcess(state: SimState, input: ParticleSimInput, delta: number): void {
  const { props } = input;
  const { lifetime } = state;
  const pcount = state.particles.length;

  const prevTime = state.time;
  state.time += delta;
  if (state.time > lifetime) {
    state.time = state.time % lifetime;
    state.cycle++;
    if (props.one_shot && state.cycle > 0) state.emitting = false;
  }

  const { emissionXform, velocityXform } = state;
  const clock = writeClock(props, state, prevTime, delta);
  const step = restartSlot;

  for (let i = 0; i < pcount; i++) {
    const p = state.particles[i]!;
    if (!state.emitting && !p.active) continue;

    restartStep(clock, i, step);
    const { localDelta } = step;
    const restart = step.restart || p.time * (1.0 - props.explosiveness) > p.lifetime;

    let tv = 0.0;

    if (restart) {
      if (!state.emitting) {
        p.active = false;
        continue;
      }
      restartParticle(state, input, p, i, tv);
      if (!props.local_coords) {
        p.velocity = transform2DXform(velocityXform, p.velocity);
        p.transform = multiplyTransform2D(emissionXform, p.transform);
      }
    } else if (!p.active) {
      continue;
    } else if (particleExpired(p.time, p.lifetime)) {
      p.active = false;
      tv = 1.0;
    } else {
      tv = advanceParticle(state, input, p, localDelta);
    }

    applyAppearance(input, p, tv);

    // Godot integrates position after the appearance pass, and does it on the
    // restart frame too, so a newborn particle is already one step along.
    const seconds = f(localDelta);
    p.transform.tx = f(p.transform.tx + f(p.velocity.x * seconds));
    p.transform.ty = f(p.transform.ty + f(p.velocity.y * seconds));
  }
}

/**
 * `p.time > p.lifetime` (`cpu_particles_2d.cpp:971`): strict, so a particle
 * exactly at its lifetime gets one more advancing step before it dies.
 */
function particleExpired(time: number, lifetime: number): boolean {
  return time > lifetime;
}

/** The `restart` branch: a fresh draw from the per-particle RNG. */
function restartParticle(
  state: SimState,
  input: ParticleSimInput,
  p: Particle,
  index: number,
  tv: number
): void {
  const { props, curves, colorInitialRamp } = input;

  const angleCurve = curves[CPUParticlesParameter.ANGLE] ?? null;
  const texAngle = angleCurve ? f(sampleCurve(angleCurve, tv)) : 1.0;
  // Godot samples the angle curve for the anim offset too
  // (`cpu_particles_2d.cpp:916-919`), and this reproduces it. Same curve, same
  // `tv`, so it reuses the value rather than a second search.
  const texAnimOffset = texAngle;

  p.active = true;
  p.seed = (state.seed + index + index + state.cycle) >>> 0;
  const rng = state.rng;
  rng.seed(p.seed);

  p.angleRand = rng.randf();
  p.scaleRand = rng.randf();
  p.hueRotRand = rng.randf();
  p.animOffsetRand = rng.randf();

  p.startColorRand = colorInitialRamp
    ? sampleGradientColor(colorInitialRamp, rng.randf())
    : { r: 1, g: 1, b: 1, a: 1 };

  // `(randf * 2.0 - 1.0) * spread` is a double, so `deg_to_rad` takes its double overload.
  const angle1Rad = f(
    f(Math.atan2(props.direction.y, props.direction.x)) + degToRad((rng.randf() * 2.0 - 1.0) * props.spread)
  );
  const direction = { x: f(Math.cos(angle1Rad)), y: f(Math.sin(angle1Rad)) };
  const velocityParam = props.params[CPUParticlesParameter.INITIAL_LINEAR_VELOCITY]!;
  p.velocity = vector2Scaled(direction, lerpf(velocityParam.min, velocityParam.max, rng.randf()));

  const angleParam = props.params[CPUParticlesParameter.ANGLE]!;
  p.rotation = degToRadf(f(texAngle * lerpf(angleParam.min, angleParam.max, p.angleRand)));

  const animOffset = props.params[CPUParticlesParameter.ANIM_OFFSET]!;
  p.custom[0] = 0.0;
  p.custom[1] = 0.0;
  p.custom[2] = f(texAnimOffset * lerpf(animOffset.min, animOffset.max, p.animOffsetRand));
  p.custom[3] = f(1.0 - rng.randf() * props.lifetime_randomness);
  p.transform = mutableTransform2D();
  p.time = 0;
  p.lifetime = state.lifetime * p.custom[3];
  p.baseColor = { r: 1, g: 1, b: 1, a: 1 };

  emitAtShape(props, state, p);
}

/** The emission-shape offset (`cpu_particles_2d.cpp:912-962`). */
function emitAtShape(props: CPUParticles2DProperties, state: SimState, p: Particle): void {
  const { rng } = state;
  switch (props.emission_shape) {
    case CPUParticles2DEmissionShape.SPHERE: {
      const t = f(TAU * rng.randf());
      const radius = f(props.emission_sphere_radius * rng.randf());
      p.transform.tx = f(f(Math.cos(t)) * radius);
      p.transform.ty = f(f(Math.sin(t)) * radius);
      break;
    }
    case CPUParticles2DEmissionShape.SPHERE_SURFACE: {
      const s = rng.randf();
      const t = f(TAU * rng.randf());
      // `1.0 - s * s` mixes a double with a float product, so the root is a double.
      const radius = f(props.emission_sphere_radius * Math.sqrt(1.0 - f(s * s)));
      p.transform.tx = f(f(Math.cos(t)) * radius);
      p.transform.ty = f(f(Math.sin(t)) * radius);
      break;
    }
    case CPUParticles2DEmissionShape.RECTANGLE: {
      // One `Vector2(rng->randf() …, rng->randf() …)` call, and C++ leaves the
      // argument order unspecified. Measured on Godot 4.6.3: particle 0 lands at
      // (+44.5, +9.3), the y-first draw. The x-first reading gives (+25.4, +16.9).
      const y = f(rng.randf() * 2.0 - 1.0);
      const x = f(rng.randf() * 2.0 - 1.0);
      p.transform.tx = f(x * props.emission_rect_extents.x);
      p.transform.ty = f(y * props.emission_rect_extents.y);
      break;
    }
    case CPUParticles2DEmissionShape.POINTS:
    case CPUParticles2DEmissionShape.DIRECTED_POINTS:
      emitAtPoint(props, state, p);
      break;
    case CPUParticles2DEmissionShape.RING:
      emitOnRing(props, state.processRng, p);
      break;
    default:
      // POINT emits from the origin, which `restartParticle` sets before the switch.
      break;
  }
}

/**
 * Places `p` on one of `emission_points`, turns a DIRECTED_POINTS velocity along that point's
 * normal, and takes its colour, each only when every point has one (`:929-950`).
 */
function emitAtPoint(props: CPUParticles2DProperties, state: SimState, p: Particle): void {
  const count = vector2Count(props.emission_points);
  const index = pickPoint(state.processRng, count);
  if (index === null) return;
  const point = vector2At(props.emission_points, index);
  p.transform.tx = point.x;
  p.transform.ty = point.y;
  const isDirected = props.emission_shape === CPUParticles2DEmissionShape.DIRECTED_POINTS;
  if (isDirected && vector2Count(props.emission_normals) === count)
    p.velocity = turnedByNormal(vector2At(props.emission_normals, index), p.velocity);
  if (colorCount(props.emission_colors) === count) p.baseColor = colorAt(props.emission_colors, index);
}

/** A place in the ring, from two draws of Godot's process-wide `Math::randf()` (`:952-957`). */
function emitOnRing(props: CPUParticles2DProperties, processRng: GodotRandomPCG, p: Particle): void {
  const t = f(TAU * processRandf(processRng));
  const outerSquared = f(props.emission_ring_radius * props.emission_ring_radius);
  const innerSquared = f(props.emission_ring_inner_radius * props.emission_ring_inner_radius);
  const radius = f(Math.sqrt(f(f(processRandf(processRng) * f(outerSquared - innerSquared)) + innerSquared)));
  p.transform.tx = f(f(Math.cos(t)) * radius);
  p.transform.ty = f(f(Math.sin(t)) * radius);
}

/** The alive branch: integrate one step, returning the normalised age `tv`. */
function advanceParticle(state: SimState, input: ParticleSimInput, p: Particle, localDelta: number): number {
  const { props, curves } = input;
  const seedRef = stepSeed;
  seedRef.value = p.seed;

  p.time += localDelta;
  p.custom[1] = f(p.time / state.lifetime);
  const tv = f(p.time / p.lifetime);

  const texLinearVelocity = sampleParam(curves, CPUParticlesParameter.INITIAL_LINEAR_VELOCITY, tv);
  const texOrbitVelocity = sampleParam(curves, CPUParticlesParameter.ORBIT_VELOCITY, tv);
  const texAngularVelocity = sampleParam(curves, CPUParticlesParameter.ANGULAR_VELOCITY, tv);
  const texLinearAccel = sampleParam(curves, CPUParticlesParameter.LINEAR_ACCEL, tv);
  const texTangentialAccel = sampleParam(curves, CPUParticlesParameter.TANGENTIAL_ACCEL, tv);
  const texRadialAccel = sampleParam(curves, CPUParticlesParameter.RADIAL_ACCEL, tv);
  const texDamping = sampleParam(curves, CPUParticlesParameter.DAMPING, tv);
  const texAngle = sampleParam(curves, CPUParticlesParameter.ANGLE, tv);
  const texAnimSpeed = sampleParam(curves, CPUParticlesParameter.ANIM_SPEED, tv);
  const texAnimOffset = sampleParam(curves, CPUParticlesParameter.ANIM_OFFSET, tv);

  force.x = props.gravity.x;
  force.y = props.gravity.y;

  // Each of the three accelerations sits behind a C++ ternary, so its
  // `rand_from_seed` draw is consumed only when the branch is taken. Drawing
  // unconditionally would desynchronise every later value in the same step.
  if (vector2LengthSquared(p.velocity) > 0) {
    const accel = lerpParam(props.params, CPUParticlesParameter.LINEAR_ACCEL, seedRef);
    addAcceleration(force, normalizeVector2Into(unit, p.velocity.x, p.velocity.y), texLinearAccel, accel);
  }

  // Radial and tangential acceleration are both measured from the emitter's
  // own origin, which for a global-coords emitter is its world position.
  diff.x = f(p.transform.tx - state.emissionXform.tx);
  diff.y = f(p.transform.ty - state.emissionXform.ty);
  if (vector2LengthSquared(diff) > 0) {
    const radial = lerpParam(props.params, CPUParticlesParameter.RADIAL_ACCEL, seedRef);
    const outward = normalizeVector2Into(unit, diff.x, diff.y);
    addAcceleration(force, outward, texRadialAccel, radial);

    // `yx * Vector2(-1, 1)` is `(-diff.y, diff.x)`, the perpendicular Godot spins tangential
    // acceleration around. It has `diff`'s length, so its unit vector is `outward` turned.
    const tangential = lerpParam(props.params, CPUParticlesParameter.TANGENTIAL_ACCEL, seedRef);
    // `direction * (tex_tangential_accel * lerp)`: one product, not two.
    turned.x = -outward.y;
    turned.y = outward.x;
    addAcceleration(force, turned, 1, f(texTangentialAccel * tangential));
  }

  const delta = f(localDelta);
  p.velocity.x = f(p.velocity.x + f(force.x * delta));
  p.velocity.y = f(p.velocity.y + f(force.y * delta));

  const orbitAmount = f(
    texOrbitVelocity * lerpParam(props.params, CPUParticlesParameter.ORBIT_VELOCITY, seedRef)
  );
  if (orbitAmount !== 0.0) {
    // Godot rotates by -ang to match ParticleProcessMaterial's clockwise matrix.
    const ang = f(orbitAmount * localDelta * TAU);
    const cr = f(Math.cos(-ang));
    const sr = f(Math.sin(-ang));
    orbitRotation.a = cr;
    orbitRotation.b = sr;
    orbitRotation.c = -sr;
    orbitRotation.d = cr;
    const rotated = transform2DBasisXformInto(turned, orbitRotation, diff);
    // `(origin - diff) + rotated`, each sum rounded as `Vector2` rounds it.
    p.transform.tx = f(f(p.transform.tx - diff.x) + rotated.x);
    p.transform.ty = f(f(p.transform.ty - diff.y) + rotated.y);
  }

  if (curves[CPUParticlesParameter.INITIAL_LINEAR_VELOCITY]) {
    // With a velocity curve, the speed is the curve, not an acceleration.
    const direction = normalizeVector2Into(unit, p.velocity.x, p.velocity.y);
    p.velocity.x = f(direction.x * texLinearVelocity);
    p.velocity.y = f(direction.y * texLinearVelocity);
  }

  if (f(props.params[CPUParticlesParameter.DAMPING]!.max + texDamping) > 0.0) {
    const damp = f(texDamping * lerpParam(props.params, CPUParticlesParameter.DAMPING, seedRef));
    const length = vector2Length(p.velocity);
    // `damp * local_delta` is a double, so the subtraction runs in double and rounds once.
    const speed = f(length - damp * localDelta);
    // `normalized() * v`: the unit vector divides by the length measured above, and is zero for none.
    const isStopped = speed < 0.0 || length === 0;
    p.velocity.x = isStopped ? 0 : f(f(p.velocity.x / length) * speed);
    p.velocity.y = isStopped ? 0 : f(f(p.velocity.y / length) * speed);
  }

  const angleParam = props.params[CPUParticlesParameter.ANGLE]!;
  let baseAngle = f(texAngle * lerpf(angleParam.min, angleParam.max, p.angleRand));
  baseAngle = f(
    baseAngle +
      p.custom[1] *
        state.lifetime *
        texAngularVelocity *
        lerpParam(props.params, CPUParticlesParameter.ANGULAR_VELOCITY, seedRef)
  );
  p.rotation = degToRadf(baseAngle);

  const animOffset = props.params[CPUParticlesParameter.ANIM_OFFSET]!;
  const offset = f(texAnimOffset * lerpf(animOffset.min, animOffset.max, p.animOffsetRand));
  const progress = f(
    f(tv * texAnimSpeed) * lerpParam(props.params, CPUParticlesParameter.ANIM_SPEED, seedRef)
  );
  p.custom[2] = f(offset + progress);

  return tv;
}

// Scratch, so a step allocates nothing. Each is valid only until the next call that writes it.

/** `alt_seed`: written by `advanceParticle` from `p.seed` at the start of each step. */
const stepSeed: SeedRef = { value: 0 };
/** Written by `advanceParticle` from gravity at the start of each step, then summed into. */
const force: Vector2 = { x: 0, y: 0 };
/** Written by `advanceParticle` at the start of each step: the particle's offset from the emitter. */
const diff: Vector2 = { x: 0, y: 0 };
/** A unit vector `advanceParticle` writes before each read. */
const unit: Vector2 = { x: 0, y: 0 };
/** The tangent of `diff`, then the orbit's turned offset, each written before it is read. */
const turned: Vector2 = { x: 0, y: 0 };
/** `orbit`'s rotation, written on each call. */
const orbitRotation: { -readonly [K in keyof Transform2DColumns]: number } = {
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  tx: 0,
  ty: 0,
};

/**
 * `force += direction * texture * random` (`cpu_particles_2d.cpp:1004-1020`), each product and the
 * sum rounded as C++ rounds a `Vector2` of floats. `force` is the caller's own to change.
 */
function addAcceleration(force: Vector2, direction: Vector2, texture: number, random: number): void {
  force.x = f(force.x + f(f(direction.x * texture) * random));
  force.y = f(force.y + f(f(direction.y * texture) * random));
}

/** Scale, colour, hue rotation and the quad's basis, run for every particle. */
function applyAppearance(input: ParticleSimInput, p: Particle, tv: number): void {
  const { props, curves, colorRamp } = input;

  const texScale = sampledScale(input, tv);

  const hueCurve = curves[CPUParticlesParameter.HUE_VARIATION] ?? null;
  // Unlike every other slot this one defaults to 0, not 1: with no curve there
  // is no hue rotation at all.
  const texHueVariation = hueCurve ? f(sampleCurve(hueCurve, tv)) : 0.0;

  const hueParam = props.params[CPUParticlesParameter.HUE_VARIATION]!;
  const hueRotAngle = f(texHueVariation * TAU * lerpf(hueParam.min, hueParam.max, p.hueRotRand));

  const base = colorRamp ? multiplyColor(sampleGradientColor(colorRamp, tv), props.color) : props.color;
  // `cpu_particles_2d.cpp:1090-1126` tints as 3D does.
  tintParticle(p, base, hueRotAngle);

  if (props.particle_flag_align_y) {
    const isMoving = vector2LengthSquared(p.velocity) > 0;
    const yAxis = normalizeVector2Into(
      unit,
      isMoving ? p.velocity.x : p.transform.c,
      isMoving ? p.velocity.y : p.transform.d
    );
    p.transform.c = yAxis.x;
    p.transform.d = yAxis.y;
    // Vector2::orthogonal() is (y, -x).
    p.transform.a = yAxis.y;
    p.transform.b = -yAxis.x;
  } else {
    const cos = f(Math.cos(p.rotation));
    const sin = f(Math.sin(p.rotation));
    p.transform.a = cos;
    p.transform.b = -sin;
    p.transform.c = sin;
    p.transform.d = cos;
  }

  const scaleParam = props.params[CPUParticlesParameter.SCALE]!;
  const drawn = lerpf(scaleParam.min, scaleParam.max, p.scaleRand);
  const scaleX = atLeastMinScale(f(texScale.x * drawn));
  const scaleY = atLeastMinScale(f(texScale.y * drawn));
  p.transform.a = f(p.transform.a * scaleX);
  p.transform.b = f(p.transform.b * scaleX);
  p.transform.c = f(p.transform.c * scaleY);
  p.transform.d = f(p.transform.d * scaleY);
}

function atLeastMinScale(axis: number): number {
  return axis < MIN_SCALE ? f(MIN_SCALE) : axis;
}

/** A curve's value at `tv`, or 1 for none: the neutral factor (`cpu_particles_2d.cpp:1075-1093`). */
function sampleOrOne(curve: Curve | null | undefined, tv: number): number {
  return curve ? f(sampleCurve(curve, tv)) : 1.0;
}

/** `tex_scale`: the per-axis curves with `split_scale`, else the one curve on both axes. */
function sampledScale(input: ParticleSimInput, tv: number): Vector2 {
  if (input.props.split_scale) {
    scaleOfAge.x = sampleOrOne(input.scaleCurves.x, tv);
    scaleOfAge.y = sampleOrOne(input.scaleCurves.y, tv);
    return scaleOfAge;
  }
  scaleOfAge.x = scaleOfAge.y = sampleOrOne(input.curves[CPUParticlesParameter.SCALE], tv);
  return scaleOfAge;
}

/** Written by `sampledScale` on each call. */
const scaleOfAge: Vector2 = { x: 1, y: 1 };

/**
 * Global coords stay in canvas space: `inv_emission_transform` is never set (`cpu_particles_2d.h:142`).
 * @perFrame
 */
function collectPose(state: SimState, props: CPUParticles2DProperties): readonly RenderedParticle[] {
  const { particles, slots, order } = state;
  const isByLifetime = props.draw_order === CPUParticles2DDrawOrder.LIFETIME;
  // SortLifetime compares `time > time`, so oldest first: the key is the negated age.
  if (isByLifetime) {
    for (let index = 0; index < particles.length; index++) order.keys[index] = -particles[index]!.time;
    sortRowsByKey(order, particles.length);
  }
  for (let slot = 0; slot < particles.length; slot++) {
    const index = isByLifetime ? order.rows[slot]! : slot;
    writeSlot(slots[slot]!, particles[index]!, index);
  }
  return slots;
}

/** @notPerFrame runs once for each slot of a settle */
function newSlot(): RenderedParticle {
  return {
    transform: TRANSFORM2D_IDENTITY,
    color: { r: 1, g: 1, b: 1, a: 1 },
    custom: [0, 0, 0, 0],
    age: 0,
    index: 0,
    active: false,
  };
}

/** @perFrame */
function writeSlot(slot: RenderedParticle, p: Particle, index: number): void {
  slot.transform = p.transform;
  slot.color = p.color;
  for (let lane = 0; lane < 4; lane++) slot.custom[lane] = p.custom[lane]!;
  slot.age = p.time;
  slot.index = index;
  slot.active = p.active;
}
