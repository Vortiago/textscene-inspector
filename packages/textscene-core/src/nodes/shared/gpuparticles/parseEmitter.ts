import { boolOr, floatOr, intOr, realOr, settableFloatOr } from '../../../parser/valueParsers';
import { parseParticleAmount } from '../cpuparticles/params';
import type { GpuEmitter } from './emitter';

/** The emitter keys both GPU particle nodes share, with the defaults both constructors set. */
export function parseGpuEmitter(properties: Record<string, string>, context: string): GpuEmitter {
  const at = (key: string) => `${context}.${key}`;
  return {
    emitting: boolOr(properties.emitting, true, at('emitting')),
    amount: parseParticleAmount(properties.amount, at('amount')),
    amountRatio: realOr(properties.amount_ratio, 1, at('amount_ratio')),
    // `set_lifetime` refuses a lifetime that is not above zero (`gpu_particles_3d.cpp:83`).
    lifetime: settableFloatOr(properties.lifetime, 1, { min: { at: 0, exclusive: true } }, at('lifetime')),
    oneShot: boolOr(properties.one_shot, false, at('one_shot')),
    preprocess: floatOr(properties.preprocess, 0, at('preprocess')),
    explosiveness: realOr(properties.explosiveness, 0, at('explosiveness')),
    randomness: realOr(properties.randomness, 0, at('randomness')),
    fixedFps: intOr(properties.fixed_fps, 30, at('fixed_fps')),
    fractDelta: boolOr(properties.fract_delta, true, at('fract_delta')),
    localCoords: boolOr(properties.local_coords, false, at('local_coords')),
    useFixedSeed: boolOr(properties.use_fixed_seed, false, at('use_fixed_seed')),
    // `set_seed` takes a `uint32_t`, so 4294967295 is the seed the file states, not -1.
    seed: intOr(properties.seed, 0, at('seed'), 'uint32'),
    // `set_interp_to_end` clamps (`gpu_particles_3d.cpp:88`).
    interpToEnd: Math.min(Math.max(realOr(properties.interp_to_end, 0, at('interp_to_end')), 0), 1),
    speedScale: floatOr(properties.speed_scale, 1, at('speed_scale')),
    interpolate: boolOr(properties.interpolate, true, at('interpolate')),
  };
}
