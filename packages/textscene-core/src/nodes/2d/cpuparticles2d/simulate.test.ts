import { describe, expect, it } from 'vitest';
import { heading } from '../../../parser/testing/parserKit';
import { parseCPUParticles2D } from './parser';
import { particleSlots, settleParticles, type ParticleSimInput } from './simulate';
import { type CPUParticles2DProperties } from './types';
import { TRANSFORM2D_IDENTITY } from '../../../godot/math/transform2d.js';
import type { Gradient } from '../../../resources/textures/gradienttexture2d/types';
import { type Curve } from '../../../resources/curves/curve/types';
import { CPUParticlesParameter } from '../../../godot/scene/cpuParticles';
import { storedReal } from '../../../godot/math/real.js';
import { GradientColorSpace, GradientInterpolationMode } from '../../../godot/scene/gradientTexture';
import { CurveTangentMode } from '../../../godot/scene/curve';
import { CURVE_DEFAULT_BAKE_RESOLUTION } from '../../../godot/scene/curve.js';

/** The live particles after the settle, none for an emitter that settles nothing. */
function settledPose(input: ParticleSimInput) {
  const settled = settleParticles(input);
  return settled ? particleSlots(settled).filter(({ active }) => active) : [];
}

const NO_CURVES: (Curve | null)[] = Array.from({ length: 12 }, () => null);

function props(overrides: Record<string, string> = {}): CPUParticles2DProperties {
  return parseCPUParticles2D(heading('CPUParticles2D', { name: 'P' }), {
    use_fixed_seed: 'true',
    seed: '4242',
    fixed_fps: '30',
    preprocess: '0.95',
    ...overrides,
  });
}

function input(overrides: Partial<ParticleSimInput> = {}): ParticleSimInput {
  return {
    props: props(),
    curves: NO_CURVES,
    colorRamp: null,
    colorInitialRamp: null,
    scaleCurves: { x: null, y: null },
    emissionTransform: TRANSFORM2D_IDENTITY,
    ...overrides,
  };
}

/** The age, in seconds, of a lone particle born on the first settle step. */
function loneParticleAge(overrides: Record<string, string>): number {
  const pose = settledPose(input({ props: props({ amount: '1', ...overrides }) }));
  return pose[0]!.age;
}

describe('the settle window', () => {
  it('spends the authored preprocess (happy path)', () => {
    // 2.51 s at 1/30 s is 76 whole frames, and the particle born on the first is 75 frames old.
    expect(loneParticleAge({ lifetime: '10', preprocess: '2.51', speed_scale: '3.0' })).toBeCloseTo(2.5, 9);
  });

  it('spends half a lifetime for a one_shot burst so it is caught mid-flight', () => {
    const substituted = settledPose(
      input({ props: props({ preprocess: '0', lifetime: '0.4', one_shot: 'true' }) })
    );
    const half = settledPose(
      input({ props: props({ preprocess: '0.2', lifetime: '0.4', one_shot: 'true' }) })
    );
    const later = settledPose(
      input({ props: props({ preprocess: '0.3', lifetime: '0.4', one_shot: 'true' }) })
    );
    expect(substituted).toEqual(half);
    expect(substituted).not.toEqual(later);
  });

  it('spends a positive window for a degenerate lifetime (edge case)', () => {
    expect(settledPose(input({ props: props({ preprocess: '0', lifetime: '0' }) })).length).toBeGreaterThan(
      0
    );
  });

  it('stops after 4096 steps so an absurd preprocess cannot hang the previewer (edge case)', () => {
    expect(loneParticleAge({ lifetime: '1000', preprocess: '100000' })).toBeCloseTo(4095 / 30, 6);
  });
});

// Godot's `local_delta` is `p_delta` unless a restart branch shortens it
// (`cpu_particles_2d.cpp:829-852`). Eight steps of 1/8 s over a 0.9375 s cycle wrap
// on the last step: `prev_time` 0.875, `time` 0.0625. Particle i restarts at
// i × 0.05859375 and spawns at the origin moving at 120 px/s, so `tx` is 120 × its motion.
describe('a restart on the step that wraps the cycle', () => {
  const wrapProps = {
    amount: '16',
    lifetime: '0.9375',
    fixed_fps: '8',
    preprocess: '1.0',
    direction: 'Vector2(1, 0)',
    spread: '0',
    initial_velocity_min: '120',
    initial_velocity_max: '120',
    gravity: 'Vector2(0, 0)',
  };

  function txOf(overrides: Record<string, string>, index: number): number {
    const pose = settledPose(input({ props: props({ ...wrapProps, ...overrides }) }));
    return pose.find((p) => p.index === index)!.transform.tx;
  }

  it('gives a restart at the tail of the cycle the slice to the boundary plus time (:839-844)', () => {
    expect(txOf({}, 15)).toBeCloseTo(120 * (0.9375 - 0.87890625 + 0.0625), 9);
  });

  it('gives a restart just after zero the slice since its instant (:845-850)', () => {
    expect(txOf({}, 1)).toBeCloseTo(120 * (0.0625 - 0.05859375), 9);
  });

  it('advances a particle that does not restart by the whole step', () => {
    // Particle 8 restarts at 0.46875, inside step 4, and then advances four whole steps.
    expect(txOf({}, 8)).toBeCloseTo(120 * (0.5 - 0.46875 + 4 * 0.125), 9);
  });

  it('gives every wrapped restart the whole step with fract_delta disabled (:842,848)', () => {
    expect(txOf({ fract_delta: 'false' }, 15)).toBeCloseTo(120 * 0.125, 9);
    expect(txOf({ fract_delta: 'false' }, 1)).toBeCloseTo(120 * 0.125, 9);
  });
});

describe('a particle past its own lifetime (cpu_particles_2d.cpp:971)', () => {
  // Under full explosiveness every particle restarts only at the cycle start, so one whose
  // randomised lifetime ends first leaves the pose before the cycle wraps.
  const burst = { amount: '32', explosiveness: '1', lifetime: '1', preprocess: '0.9' };

  it('keeps every particle alive while each lifetime spans the cycle', () => {
    expect(settledPose(input({ props: props(burst) }))).toHaveLength(32);
  });

  it('drops the particles whose randomised lifetime has passed', () => {
    const pose = settledPose(input({ props: props({ ...burst, lifetime_randomness: '0.9' }) }));
    expect(pose.length).toBeGreaterThan(0);
    expect(pose.length).toBeLessThan(32);
  });

  it('advances a particle exactly at its lifetime one more step before it expires', () => {
    // Seed 4242's lifetime draw is 0.5929864645004272, so this randomness halves the lifetime
    // to exactly 0.5 s. Six steps of 1/8 s check it at age 0.5 and leave it at 0.625.
    const atLifetime = { ...burst, amount: '1', fixed_fps: '8', preprocess: '0.75' };
    const pose = settledPose(
      input({ props: props({ ...atLifetime, lifetime_randomness: '0.8431895665969956' }) })
    );
    expect(pose.map((p) => p.age)).toEqual([0.625]);
  });
});

// Godot integrates `p.transform[2] += p.velocity * local_delta` for every
// particle, restart included (`cpu_particles_2d.cpp:1151`). With `fract_delta`
// (default on, `cpu_particles_2d.h:138`) a mid-frame restart gets only the
// remainder of the frame, which spreads same-step births into a solid bar.
describe('a restarting particle’s partial first step (comb vs. bar)', () => {
  // Particle i restarts at i/100. At the first step (time = 1/30) only i=0..3
  // restart, each with local_delta = time - i/100, and a restarting particle
  // spawns at the origin, so tx is exactly `120 * local_delta`.
  const streamProps = {
    amount: '100',
    lifetime: '1.0',
    fixed_fps: '30',
    preprocess: '0.01', // < 1/30, so the settle loop runs exactly one step
    direction: 'Vector2(1, 0)',
    spread: '0',
    initial_velocity_min: '120',
    initial_velocity_max: '120',
    gravity: 'Vector2(0, 0)',
  };

  it('spreads the newest particles across the frame (fract_delta default true — a solid bar)', () => {
    const pose = settledPose(input({ props: props(streamProps) }));
    const txOf = (index: number) => pose.find((p) => p.index === index)!.transform.tx;

    expect(txOf(0)).toBeCloseTo(4.0, 6);
    expect(txOf(1)).toBeCloseTo(2.8, 6);
    expect(txOf(2)).toBeCloseTo(1.6, 6);
    expect(txOf(3)).toBeCloseTo(0.4, 6);
    // Every y stays 0: direction is pure +X and spread is 0.
    for (const index of [0, 1, 2, 3]) {
      expect(pose.find((p) => p.index === index)!.transform.ty).toBeCloseTo(0, 6);
    }
  });

  it('bunches the newest particles at one position with fract_delta disabled (the comb)', () => {
    const pose = settledPose(input({ props: props({ ...streamProps, fract_delta: 'false' }) }));
    const txOf = (index: number) => pose.find((p) => p.index === index)!.transform.tx;

    // Every particle that restarted this step gets the whole frame's motion, so
    // all land at the same displacement.
    expect(txOf(0)).toBeCloseTo(4.0, 6);
    expect(txOf(1)).toBeCloseTo(4.0, 6);
    expect(txOf(2)).toBeCloseTo(4.0, 6);
    expect(txOf(3)).toBeCloseTo(4.0, 6);
  });
});

describe('the substituted window is one of Godot’s own settles', () => {
  // `_update_internal` spends a requested advance and an authored `preprocess`
  // through one loop, with `speed_scale` forced to 1 (`cpu_particles_2d.cpp:727-738`).
  // Measured: a fixture without its `preprocess` line, rendered with
  // `pnpm ref:godot … --particles <that preprocess>`, is byte-identical.
  it('matches the pose the same emitter would settle to with `preprocess = lifetime`', () => {
    const substituted = settledPose(input({ props: props({ preprocess: '0', lifetime: '0.95' }) }));
    const authored = settledPose(input({ props: props({ preprocess: '0.95', lifetime: '0.95' }) }));
    expect(substituted).toEqual(authored);
    expect(substituted.length).toBeGreaterThan(0);
  });

  it('ignores speed_scale, because Godot’s settle forces it to 1', () => {
    const fast = settledPose(input({ props: props({ preprocess: '0', speed_scale: '3' }) }));
    const plain = settledPose(input({ props: props({ preprocess: '0', speed_scale: '1' }) }));
    expect(fast).toEqual(plain);
    expect(plain.length).toBeGreaterThan(0);
  });

  it('runs whole frames, so a window that is not a multiple of the step overshoots', () => {
    // At `fixed_fps = 30`, 0.95 s and 0.96 s are both spent as 29 whole frames
    // and land on one pose, 0.9667 s in. A shortened last step would separate
    // them. 0.9 s is 27 frames and must not land there, or any two inputs pass.
    const substituted = settledPose(input({ props: props({ preprocess: '0', lifetime: '0.95' }) }));
    const sameBucket = settledPose(input({ props: props({ preprocess: '0.96', lifetime: '0.95' }) }));
    const earlier = settledPose(input({ props: props({ preprocess: '0.9', lifetime: '0.95' }) }));
    expect(substituted).toEqual(sameBucket);
    expect(substituted).not.toEqual(earlier);
  });
});

describe('the first draw after the settle (cpu_particles_2d.cpp:1279-1282)', () => {
  const firstDrawAge = (fixedFps: string, speedScale: string) =>
    loneParticleAge({ fixed_fps: fixedFps, speed_scale: speedScale, lifetime: '10', preprocess: '0.01' });

  it('steps a 1000 Hz emitter once more, at speed_scale, as the floored zero delta reaches its step', () => {
    expect(firstDrawAge('1000', '2') - firstDrawAge('1000', '0')).toBeCloseTo(0.002, 9);
  });

  it('steps a 2000 Hz emitter twice, as the floored delta holds two steps', () => {
    expect(firstDrawAge('2000', '2') - firstDrawAge('2000', '0')).toBeCloseTo(0.002, 9);
  });

  it('adds no time to a 30 Hz emitter, whose zero frame delta is its whole step', () => {
    expect(firstDrawAge('0', '2')).toBe(firstDrawAge('0', '0'));
  });

  it('adds no time to a fixed rate below 1000 Hz', () => {
    expect(firstDrawAge('120', '2')).toBe(firstDrawAge('120', '0'));
  });
});

describe('settleParticles', () => {
  it('renders nothing at all when `emitting = false` (Godot cpu_particles_2d.cpp:717-728)', () => {
    expect(settledPose(input({ props: props({ emitting: 'false' }) }))).toEqual([]);
  });

  it('renders nothing when `emitting = false` even with a long preprocess and many particles', () => {
    const pose = settledPose(input({ props: props({ emitting: 'false', amount: '64', preprocess: '5.0' }) }));
    expect(pose).toEqual([]);
  });

  it('fills a continuous emitter with live particles (happy path)', () => {
    const pose = settledPose(input({ props: props({ amount: '16' }) }));
    expect(pose.length).toBeGreaterThan(0);
    expect(pose.length).toBeLessThanOrEqual(16);
  });

  it('is byte-stable across runs for the same input', () => {
    const first = settledPose(input({ props: props({ amount: '12' }) }));
    const second = settledPose(input({ props: props({ amount: '12' }) }));
    expect(second).toEqual(first);
  });

  it('produces the same pose without `use_fixed_seed` as with the fixed preview seed', () => {
    // Godot randomises the seed on construction, and the substitute is a
    // constant, so the two spellings must agree.
    const authored = settledPose(
      input({ props: props({ use_fixed_seed: 'false', seed: '999', amount: '10' }) })
    );
    const different = settledPose(
      input({ props: props({ use_fixed_seed: 'false', seed: '1', amount: '10' }) })
    );
    expect(different).toEqual(authored);
  });

  it('changes the pose when the fixed seed changes', () => {
    // Something random must actually be in play: at Godot's defaults every
    // parameter range is degenerate (min === max) and the draws cancel out.
    const random = { amount: '10', spread: '180', initial_velocity_min: '10', initial_velocity_max: '100' };
    const a = settledPose(input({ props: props({ ...random, seed: '1' }) }));
    const b = settledPose(input({ props: props({ ...random, seed: '2' }) }));
    expect(a).not.toEqual(b);
  });

  it('leaves the pose alone when the seed changes but no parameter is random', () => {
    // Every default range is min === max, so the RNG stream has nothing to vary.
    const a = settledPose(input({ props: props({ seed: '1', amount: '10' }) }));
    const b = settledPose(input({ props: props({ seed: '2', amount: '10' }) }));
    expect(a).toEqual(b);
  });

  it('spreads a Sphere emission inside its radius (emission shapes)', () => {
    const pose = settledPose(
      input({
        props: props({
          amount: '48',
          emission_shape: '1',
          emission_sphere_radius: '10',
          gravity: 'Vector2(0, 0)',
          preprocess: '0.033',
        }),
      })
    );
    expect(pose.length).toBeGreaterThan(0);
    for (const particle of pose) {
      expect(Math.hypot(particle.transform.tx, particle.transform.ty)).toBeLessThanOrEqual(10.001);
    }
    // A filled disc puts some particles well inside, and a surface ring would not.
    expect(pose.some((p) => Math.hypot(p.transform.tx, p.transform.ty) < 7)).toBe(true);
  });

  it('places a SphereSurface emission on a shell, never at the centre', () => {
    const pose = settledPose(
      input({
        props: props({
          amount: '48',
          emission_shape: '2',
          emission_sphere_radius: '10',
          gravity: 'Vector2(0, 0)',
          preprocess: '0.033',
        }),
      })
    );
    for (const particle of pose) {
      expect(Math.hypot(particle.transform.tx, particle.transform.ty)).toBeLessThanOrEqual(10.001);
    }
  });

  it('confines a Rectangle emission to its extents', () => {
    const pose = settledPose(
      input({
        props: props({
          amount: '48',
          emission_shape: '3',
          emission_rect_extents: 'Vector2(20, 5)',
          gravity: 'Vector2(0, 0)',
          preprocess: '0.033',
        }),
      })
    );
    expect(pose.length).toBeGreaterThan(0);
    for (const particle of pose) {
      expect(Math.abs(particle.transform.tx)).toBeLessThanOrEqual(20.001);
      expect(Math.abs(particle.transform.ty)).toBeLessThanOrEqual(5.001);
    }
  });

  it('places Rectangle particles where Godot 4.6.3 actually puts them', () => {
    // Measured with `pnpm ref:godot` on unit-cpuparticles2d-emission-shapes.tscn:
    // the Rectangle emitter (seed 11, extents 80x30) puts particle 0 at
    // (+44.5, +9.3). Only a right-to-left draw of the two `rng->randf()`
    // arguments of Godot's one `Vector2(…)` call reproduces it.
    const pose = settledPose(
      input({
        props: props({
          amount: '64',
          seed: '11',
          lifetime: '1.0',
          preprocess: '0.0334',
          emission_shape: '3',
          emission_rect_extents: 'Vector2(80, 30)',
          gravity: 'Vector2(0, 0)',
        }),
      })
    );
    expect(pose.length).toBeGreaterThan(0);
    const first = pose.find((p) => p.index === 0)!;
    expect(first.transform.tx).toBeCloseTo(45.2, 1);
    expect(first.transform.ty).toBeCloseTo(9.5, 1);
  });

  it('keeps a Point emission at the origin on its birth frame', () => {
    const pose = settledPose(
      input({
        props: props({
          amount: '8',
          explosiveness: '1',
          gravity: 'Vector2(0, 0)',
          preprocess: '0.0334',
        }),
      })
    );
    for (const particle of pose) {
      expect(particle.transform.tx).toBeCloseTo(0, 6);
      expect(particle.transform.ty).toBeCloseTo(0, 6);
    }
  });

  it('pulls particles along gravity', () => {
    const falling = settledPose(
      input({ props: props({ amount: '8', gravity: 'Vector2(0, 400)', explosiveness: '1' }) })
    );
    const rising = settledPose(
      input({ props: props({ amount: '8', gravity: 'Vector2(0, -400)', explosiveness: '1' }) })
    );
    const meanY = (pose: typeof falling) => pose.reduce((sum, p) => sum + p.transform.ty, 0) / pose.length;
    expect(meanY(falling)).toBeGreaterThan(0);
    expect(meanY(rising)).toBeLessThan(0);
  });

  it('sends particles along `direction` when `spread` is zero', () => {
    const pose = settledPose(
      input({
        props: props({
          amount: '8',
          spread: '0',
          direction: 'Vector2(1, 0)',
          initial_velocity_min: '100',
          initial_velocity_max: '100',
          gravity: 'Vector2(0, 0)',
          explosiveness: '1',
        }),
      })
    );
    for (const particle of pose) {
      expect(particle.transform.tx).toBeGreaterThan(0);
      expect(particle.transform.ty).toBeCloseTo(0, 6);
    }
  });

  it('scales the quad by `scale_amount`', () => {
    const pose = settledPose(
      input({ props: props({ amount: '4', scale_amount_min: '3', scale_amount_max: '3' }) })
    );
    for (const particle of pose) {
      expect(Math.hypot(particle.transform.a, particle.transform.b)).toBeCloseTo(3, 5);
      expect(Math.hypot(particle.transform.c, particle.transform.d)).toBeCloseTo(3, 5);
    }
  });

  describe('split_scale', () => {
    const constantCurve = (value: number): Curve => ({
      points: [0, 1].map((x) => ({
        position: { x, y: value },
        leftTangent: 0,
        rightTangent: 0,
        leftMode: CurveTangentMode.FREE,
        rightMode: CurveTangentMode.FREE,
      })),
      minValue: 0,
      maxValue: 4,
      minDomain: 0,
      maxDomain: 1,
      bakeResolution: CURVE_DEFAULT_BAKE_RESOLUTION,
    });
    const axisLengths = (overrides: Partial<ParticleSimInput>) =>
      settledPose(input({ props: props({ amount: '1', split_scale: 'true' }), ...overrides })).map((p) => [
        Math.hypot(p.transform.a, p.transform.b),
        Math.hypot(p.transform.c, p.transform.d),
      ]);

    it('stretches each quad axis by its own curve (`cpu_particles_2d.cpp:1075-1086`)', () => {
      const [x, y] = axisLengths({ scaleCurves: { x: constantCurve(2), y: constantCurve(0.5) } })[0]!;
      expect(x).toBeCloseTo(2, 5);
      expect(y).toBeCloseTo(0.5, 5);
    });

    it('leaves an axis without a curve at 1', () => {
      const [x, y] = axisLengths({ scaleCurves: { x: constantCurve(3), y: null } })[0]!;
      expect(x).toBeCloseTo(3, 5);
      expect(y).toBeCloseTo(1, 5);
    });

    it('ignores the `scale_amount` curve, which only the unsplit branch reads', () => {
      const curves = NO_CURVES.slice();
      curves[CPUParticlesParameter.SCALE] = constantCurve(4);
      const [x, y] = axisLengths({ curves, scaleCurves: { x: null, y: null } })[0]!;
      expect([x, y]).toEqual([1, 1].map((one) => expect.closeTo(one, 5)));
    });

    it('floors a zero or negative axis at 0.00001 (`:1142-1147`)', () => {
      const [x, y] = axisLengths({ scaleCurves: { x: constantCurve(0), y: constantCurve(-2) } })[0]!;
      expect(x).toBeCloseTo(0.00001, 9);
      expect(y).toBeCloseTo(0.00001, 9);
    });

    it('is read only when `split_scale` is on', () => {
      const pose = settledPose(
        input({
          props: props({ amount: '1' }),
          scaleCurves: { x: constantCurve(3), y: constantCurve(3) },
        })
      );
      expect(Math.hypot(pose[0]!.transform.a, pose[0]!.transform.b)).toBeCloseTo(1, 5);
    });
  });

  it('shapes `scale_amount` over the particle’s age through its Curve', () => {
    const shrinking: Curve = {
      points: [
        {
          position: { x: 0, y: 1 },
          leftTangent: 0,
          rightTangent: 0,
          leftMode: CurveTangentMode.FREE,
          rightMode: CurveTangentMode.FREE,
        },
        {
          position: { x: 1, y: 0 },
          leftTangent: 0,
          rightTangent: 0,
          leftMode: CurveTangentMode.FREE,
          rightMode: CurveTangentMode.FREE,
        },
      ],
      minValue: 0,
      maxValue: 1,
      minDomain: 0,
      maxDomain: 1,
      bakeResolution: CURVE_DEFAULT_BAKE_RESOLUTION,
    };
    const curves = NO_CURVES.slice();
    curves[CPUParticlesParameter.SCALE] = shrinking;

    const pose = settledPose(input({ props: props({ amount: '24', lifetime: '1' }), curves }));
    // A steady-state emitter holds particles at every age, so the curve must
    // give a range of quad sizes.
    const sizes = pose.map((p) => Math.hypot(p.transform.a, p.transform.b));
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeGreaterThan(0.2);
  });

  it('samples `color_ramp` over the particle’s age', () => {
    const ramp: Gradient = {
      stops: [
        { offset: 0, color: { r: 1, g: 0, b: 0, a: 1 } },
        { offset: 1, color: { r: 0, g: 0, b: 1, a: 1 } },
      ],
      interpolationMode: GradientInterpolationMode.LINEAR,
      interpolationColorSpace: GradientColorSpace.SRGB,
    };
    const pose = settledPose(input({ props: props({ amount: '24' }), colorRamp: ramp }));
    const reds = pose.map((p) => p.color.r);
    expect(Math.max(...reds)).toBeGreaterThan(0.6);
    expect(Math.min(...reds)).toBeLessThan(0.4);
    for (const particle of pose) {
      expect(particle.color.r + particle.color.b).toBeCloseTo(1, 2);
    }
  });

  it('multiplies the flat `color` into every particle, hue quirk and all', () => {
    const pose = settledPose(input({ props: props({ amount: '6', color: 'Color(0.5, 0.25, 1, 0.5)' }) }));
    expect(pose.length).toBeGreaterThan(0);
    for (const particle of pose) {
      // Godot always runs the hue-rotation matrix, and at zero variation its third
      // row is (-0.300, -0.588, 0.886) + (0.299, 0.587, 0.114), that is
      // (-0.001, -0.001, 1). A blue channel of 1 costs red and green 0.001 each,
      // the engine's own bleed.
      expect(particle.color.r).toBeCloseTo(0.5 - 0.001, 6);
      expect(particle.color.g).toBeCloseTo(0.25 - 0.001, 6);
      expect(particle.color.b).toBeCloseTo(1, 6);
      expect(particle.color.a).toBeCloseTo(0.5, 6);
    }
  });

  it('draws oldest-first under draw_order = Lifetime', () => {
    const base = { amount: '24', draw_order: '1' };
    const pose = settledPose(input({ props: props(base) }));
    for (let i = 1; i < pose.length; i++) {
      expect(pose[i - 1]!.age).toBeGreaterThanOrEqual(pose[i]!.age);
    }
  });

  // Godot 4.6.3: `Array.sort_custom`, which runs `SortArray`, turns 17 or more equal items round.
  it.each([
    [16, Array.from({ length: 16 }, (_, index) => index)],
    [20, Array.from({ length: 20 }, (_, index) => 19 - index)],
  ])('orders %d particles of one age as SortArray leaves equal items', (amount, order) => {
    const burst = { amount: String(amount), draw_order: '1', explosiveness: '1', preprocess: '0.5' };
    const pose = settledPose(input({ props: props(burst) }));
    expect(new Set(pose.map(({ age }) => age)).size).toBe(1);
    expect(pose.map(({ index }) => index)).toEqual(order);
  });

  it('keeps index order under draw_order = Index', () => {
    const pose = settledPose(input({ props: props({ amount: '24', draw_order: '0' }) }));
    for (let i = 1; i < pose.length; i++) {
      expect(pose[i - 1]!.index).toBeLessThan(pose[i]!.index);
    }
  });

  it('orients the quad along velocity under `particle_flag_align_y`', () => {
    const pose = settledPose(
      input({
        props: props({
          amount: '8',
          particle_flag_align_y: 'true',
          spread: '0',
          direction: 'Vector2(1, 0)',
          initial_velocity_min: '100',
          initial_velocity_max: '100',
          gravity: 'Vector2(0, 0)',
          explosiveness: '1',
        }),
      })
    );
    for (const particle of pose) {
      // Y column points along +X (the velocity). X column is its orthogonal.
      expect(particle.transform.c).toBeCloseTo(1, 4);
      expect(particle.transform.d).toBeCloseTo(0, 4);
    }
  });

  it('keeps a global-coords pose in canvas space, where the emitter scale does not reach the quad', () => {
    // Godot draws a global-coords emitter at the canvas transform and never assigns the
    // `inv_emission_transform` it applies (`cpu_particles_2d.cpp:1192-1194`).
    const emissionTransform = { a: 2, b: 0, c: 0, d: 2, tx: 0, ty: 0 };
    const global = settledPose(
      input({ props: props({ amount: '4', local_coords: 'false' }), emissionTransform })
    );
    for (const particle of global) {
      expect(Math.hypot(particle.transform.a, particle.transform.b)).toBeCloseTo(1, 5);
    }
  });

  it('leaves the quad in node space when `local_coords` is true', () => {
    const emissionTransform = { a: 2, b: 0, c: 0, d: 2, tx: 0, ty: 0 };
    const local = settledPose(
      input({ props: props({ amount: '4', local_coords: 'true' }), emissionTransform })
    );
    for (const particle of local) {
      expect(Math.hypot(particle.transform.a, particle.transform.b)).toBeCloseTo(1, 5);
    }
  });

  it('survives a degenerate emitter transform without producing NaN (error path)', () => {
    const singular = { a: 0, b: 0, c: 0, d: 0, tx: 5, ty: 5 };
    const pose = settledPose(input({ props: props({ amount: '4' }), emissionTransform: singular }));
    for (const particle of pose) {
      expect(Number.isFinite(particle.transform.tx)).toBe(true);
      expect(Number.isFinite(particle.transform.a)).toBe(true);
    }
  });
});

// The expected values come from Godot 4.6.3: a GDScript port of the single-particle path of
// `CPUParticles2D::_particles_process` (cpu_particles_2d.cpp:765-1112), run through Godot's own
// float `Vector2` maths. A double simulation gives 0.44721360 for the first case, Godot 0.44721353.
describe('the simulation in real_t float (cpu_particles_2d.cpp:765-1112)', () => {
  const FRAME_STEPS = { thirty: '0.52', sixty: '0.66' };

  /** One particle, no spread, a fixed speed, and the aligned frame Godot writes. */
  function alignedPose(overrides: Record<string, string>, emissionTransform = TRANSFORM2D_IDENTITY) {
    const pose = settledPose(
      input({
        emissionTransform,
        props: props({
          amount: '1',
          particle_flag_align_y: 'true',
          spread: '0',
          local_coords: 'true',
          gravity: 'Vector2(0, 0)',
          ...overrides,
        }),
      })
    );
    return pose[0]!.transform;
  }

  function speed(value: string) {
    return { initial_velocity_min: value, initial_velocity_max: value };
  }

  it('normalises the velocity of the issue case to Godot’s float value', () => {
    const transform = alignedPose({
      direction: 'Vector2(1, 2)',
      ...speed('100'),
      preprocess: '0.01',
      fixed_fps: '30',
    });
    expect(transform).toEqual({
      a: storedReal(0.89442718029),
      b: storedReal(-0.44721353054),
      c: storedReal(0.44721353054),
      d: storedReal(0.89442718029),
      tx: storedReal(1.490711927414),
      ty: storedReal(2.981424331665),
    });
  });

  it('keeps the aligned frame through renormalising damping steps', () => {
    const transform = alignedPose({
      direction: 'Vector2(1, 2)',
      ...speed('100'),
      preprocess: FRAME_STEPS.thirty,
      fixed_fps: '30',
    });
    expect(transform).toEqual({
      a: storedReal(0.89442718029),
      b: storedReal(-0.44721353054),
      c: storedReal(0.44721353054),
      d: storedReal(0.89442718029),
      tx: storedReal(23.851388931274),
      ty: storedReal(47.702781677246),
    });
  });

  it('integrates gravity in float', () => {
    const transform = alignedPose({
      direction: 'Vector2(1, 2)',
      ...speed('100'),
      gravity: 'Vector2(0, 980)',
      preprocess: FRAME_STEPS.thirty,
      fixed_fps: '30',
    });
    expect(transform).toEqual({
      a: storedReal(0.997034788132),
      b: storedReal(-0.076951093972),
      c: storedReal(0.076951093972),
      d: storedReal(0.997034788132),
      tx: storedReal(23.851388931274),
      ty: storedReal(178.369476318359),
    });
  });

  it('damps and accelerates along the velocity in float', () => {
    const transform = alignedPose({
      direction: 'Vector2(3, -1)',
      ...speed('250'),
      gravity: 'Vector2(15, 980)',
      damping_min: '40',
      damping_max: '40',
      linear_accel_min: '25',
      linear_accel_max: '25',
      preprocess: FRAME_STEPS.thirty,
      fixed_fps: '30',
    });
    expect(transform).toEqual({
      a: storedReal(0.861765563488),
      b: storedReal(-0.507306873798),
      c: storedReal(0.507306873798),
      d: storedReal(0.861765563488),
      tx: storedReal(126.807250976562),
      ty: storedReal(87.52466583252),
    });
  });

  it('keeps a negative acceleration and a faster frame rate in float', () => {
    const transform = alignedPose({
      direction: 'Vector2(-2, 5)',
      ...speed('77'),
      gravity: 'Vector2(0, 98)',
      damping_min: '7.5',
      damping_max: '7.5',
      linear_accel_min: '-12',
      linear_accel_max: '-12',
      preprocess: FRAME_STEPS.sixty,
      fixed_fps: '60',
    });
    expect(transform).toEqual({
      a: storedReal(0.979723393917),
      b: storedReal(0.200354531407),
      c: storedReal(-0.200354531407),
      d: storedReal(0.979723393917),
      tx: storedReal(-17.802814483643),
      ty: storedReal(64.867774963379),
    });
  });

  it('renormalises the kept frame of a particle that damping stopped (edge case)', () => {
    // Velocity is zero from the second step, so the Y column stays and renormalises each step.
    const transform = alignedPose({
      direction: 'Vector2(1, 2)',
      ...speed('100'),
      damping_min: '5000',
      damping_max: '5000',
      preprocess: FRAME_STEPS.thirty,
      fixed_fps: '30',
    });
    expect(transform).toEqual({
      a: storedReal(0.894427239895),
      b: storedReal(-0.447213560343),
      c: storedReal(0.447213560343),
      d: storedReal(0.894427239895),
      tx: storedReal(1.490711927414),
      ty: storedReal(2.981424331665),
    });
  });

  describe('with a global-coords emitter', () => {
    // Every component is exact in float, so Godot and this start from the same transform.
    const emission = { a: 1.5, b: 0.5, c: -0.25, d: 2, tx: 13.5, ty: -7.25 };
    const global = { local_coords: 'false', preprocess: FRAME_STEPS.thirty, fixed_fps: '30' };

    it('measures radial and tangential acceleration from the emitter origin', () => {
      const transform = alignedPose(
        {
          ...global,
          direction: 'Vector2(1, 2)',
          ...speed('100'),
          gravity: 'Vector2(0, 98)',
          radial_accel_min: '30',
          radial_accel_max: '30',
          tangential_accel_min: '20',
          tangential_accel_max: '20',
        },
        emission
      );
      expect(transform).toEqual({
        a: storedReal(0.990091860294),
        b: storedReal(-0.140421256423),
        c: storedReal(0.140421256423),
        d: storedReal(0.990091860294),
        tx: storedReal(35.551021575928),
        ty: storedReal(117.605186462402),
      });
    });

    it('orbits around the emitter origin through a float rotation', () => {
      const transform = alignedPose(
        {
          ...global,
          direction: 'Vector2(-3, 1)',
          ...speed('60'),
          gravity: 'Vector2(5, 0)',
          orbit_velocity_min: '0.3',
          orbit_velocity_max: '0.3',
        },
        emission
      );
      expect(transform).toEqual({
        a: storedReal(0.107637323439),
        b: storedReal(0.994190216064),
        c: storedReal(-0.994190216064),
        d: storedReal(0.107637323439),
        tx: storedReal(-24.729776382446),
        ty: storedReal(17.802280426025),
      });
    });
  });
});

describe('the POINTS, DIRECTED_POINTS and RING shapes', () => {
  /** Still particles, so each sits where it was born. */
  const STILL = { gravity: 'Vector2(0, 0)', initial_velocity_min: '0', initial_velocity_max: '0' };
  const POINTS = [
    { x: 10, y: -5 },
    { x: -20, y: 0 },
    { x: 0, y: 30 },
  ];
  const FLAT_POINTS = 'PackedVector2Array(10, -5, -20, 0, 0, 30)';

  /** Every particle born on the first step, so none still waits at the origin. */
  function pose(overrides: Record<string, string>) {
    return settledPose(
      input({ props: props({ amount: '24', explosiveness: '1', preprocess: '0.033', ...overrides }) })
    );
  }

  it('places every POINTS particle on one of the points, with that point colour (happy path)', () => {
    const particles = pose({
      ...STILL,
      emission_shape: '4',
      emission_points: FLAT_POINTS,
      emission_colors: 'PackedColorArray(1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1)',
    });
    for (const { transform, color } of particles) {
      const index = POINTS.findIndex(({ x, y }) => x === transform.tx && y === transform.ty);
      expect(index).toBeGreaterThanOrEqual(0);
      expect([color.r, color.g, color.b][index]).toBeGreaterThan(0.9);
    }
    expect(new Set(particles.map(({ transform }) => transform.tx))).toEqual(new Set([10, -20, 0]));
  });

  it('keeps the colour when the colours do not match the points one for one (edge case)', () => {
    const particles = pose({
      ...STILL,
      emission_shape: '4',
      emission_points: FLAT_POINTS,
      emission_colors: 'PackedColorArray(1, 0, 0, 1)',
    });
    expect(particles.every(({ color }) => color.r > 0.9 && color.g > 0.9 && color.b > 0.9)).toBe(true);
  });

  it('emits from the origin for POINTS with no points (edge case)', () => {
    const particles = pose({ ...STILL, emission_shape: '4' });
    expect(particles.every(({ transform }) => transform.tx === 0 && transform.ty === 0)).toBe(true);
  });

  it("turns a DIRECTED_POINTS velocity into the point's normal", () => {
    // Direction +x through the frame (normal, normal.orthogonal()) of normal +y moves along +y.
    const [particle] = pose({
      amount: '1',
      gravity: 'Vector2(0, 0)',
      spread: '0',
      initial_velocity_min: '60',
      initial_velocity_max: '60',
      emission_shape: '5',
      emission_points: 'PackedVector2Array(10, -5)',
      emission_normals: 'PackedVector2Array(0, 1)',
    });
    expect(particle!.transform.tx).toBe(10);
    expect(particle!.transform.ty).toBeGreaterThan(-5);
  });

  /** One DIRECTED_POINTS particle moving +x, born at (10, -5). */
  function directed(overrides: Record<string, string>) {
    return pose({
      amount: '1',
      gravity: 'Vector2(0, 0)',
      spread: '0',
      initial_velocity_min: '60',
      initial_velocity_max: '60',
      emission_shape: '5',
      emission_points: 'PackedVector2Array(10, -5)',
      ...overrides,
    })[0]!;
  }

  it('takes the point colour for DIRECTED_POINTS too', () => {
    const { color } = directed({ emission_colors: 'PackedColorArray(0, 1, 1, 1)' });
    expect([color.r < 0.1, color.g > 0.9, color.b > 0.9]).toEqual([true, true, true]);
  });

  it('keeps the velocity when the normals do not match the points one for one (edge case)', () => {
    const { transform } = directed({ emission_normals: 'PackedVector2Array(0, 1, 1, 0)' });
    expect([transform.tx > 10, transform.ty]).toEqual([true, -5]);
  });

  it('places every RING particle between the inner and the outer radius', () => {
    const particles = pose({
      ...STILL,
      emission_shape: '6',
      emission_ring_radius: '40',
      emission_ring_inner_radius: '25',
    });
    const radii = particles.map(({ transform }) => Math.hypot(transform.tx, transform.ty));
    expect(Math.min(...radii)).toBeGreaterThanOrEqual(24.999);
    expect(Math.max(...radii)).toBeLessThanOrEqual(40.001);
    expect(new Set(radii).size).toBe(particles.length);
  });

  /**
   * The values of `unit-cpuparticles2d-ring.tscn`. Godot seeds the generator that places a RING
   * particle from the clock, so no Godot run fixes where each particle sits: the test holds what
   * every run shares, which the scene's pixel count cannot show.
   */
  it('draws every particle of the ring fixture on its ring, at its scale and in its colour', () => {
    const particles = settledPose(
      input({
        props: props({
          amount: '48',
          lifetime: '1.5',
          preprocess: '1.5',
          seed: '5',
          emission_shape: '6',
          emission_ring_radius: '120',
          emission_ring_inner_radius: '90',
          gravity: 'Vector2(0, 0)',
          scale_amount_min: '3',
          scale_amount_max: '3',
          color: 'Color(1, 0.85, 0.3, 1)',
        }),
      })
    );
    expect(particles).toHaveLength(48);
    for (const { transform, color } of particles) {
      const radius = Math.hypot(transform.tx, transform.ty);
      expect(radius).toBeGreaterThanOrEqual(89.999);
      expect(radius).toBeLessThanOrEqual(120.001);
      expect(Math.hypot(transform.a, transform.b)).toBeCloseTo(3, 4);
      [1, 0.85, 0.3, 1].forEach((channel, i) =>
        expect([color.r, color.g, color.b, color.a][i]).toBeCloseTo(channel, 3)
      );
    }
  });
});
