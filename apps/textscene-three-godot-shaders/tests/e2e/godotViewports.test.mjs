import { describe, expect, it } from 'vitest';
import { godotRuns, SCENES_PER_RUN_AT_MOST } from './godotViewports.mjs';

const NO_SCATTERING = 'environment/subsurface_scattering/subsurface_scattering_quality=0';

const scene = (name, clock) => ({ name, ...(clock ? { clock } : {}) });

describe('godotRuns', () => {
  it('runs the scenes of no clock together, with no options', () => {
    const runs = godotRuns([scene('a'), scene('b')]);
    expect(runs).toEqual([{ scenes: [scene('a'), scene('b')], options: { arguments: [], settings: '' } }]);
  });

  it('runs each clock apart, as Godot holds one step and one rollover per run', () => {
    const slow = { fixedFps: 3, rolloverSeconds: 1.2, frames: 4 };
    const fast = { fixedFps: 8, rolloverSeconds: 3600, frames: 4 };
    const runs = godotRuns([scene('a', slow), scene('b'), scene('c', fast), scene('d', slow)]);
    expect(runs.map((run) => run.scenes.map((each) => each.name))).toEqual([['b'], ['a', 'd'], ['c']]);
    expect(runs[1].options).toEqual({
      arguments: ['--fixed-fps', '3'],
      settings:
        '[rendering]\nlimits/time/time_rollover_secs=1.2\n\n[physics]\ncommon/physics_jitter_fix=0.0\n',
    });
  });

  it('runs each rendering method apart, in a project that names it', () => {
    const compatibility = { ...scene('b'), renderingMethod: 'gl_compatibility' };
    const runs = godotRuns([scene('a'), compatibility]);
    expect(runs.map((run) => run.scenes)).toEqual([[scene('a')], [compatibility]]);
    expect(runs[1].options).toEqual({
      arguments: [],
      settings: '[rendering]\nrenderer/rendering_method="gl_compatibility"\n',
    });
  });

  it('runs a scene with the depth prepass turned off apart, in a project that turns it off', () => {
    const prepassOff = { ...scene('b'), depthPrepass: false };
    const runs = godotRuns([scene('a'), prepassOff]);
    expect(runs.map((run) => run.scenes)).toEqual([[scene('a')], [prepassOff]]);
    expect(runs[1].options).toEqual({
      arguments: [],
      settings: '[rendering]\ndriver/depth_prepass/enable=false\n',
    });
  });

  it('runs a scene with its own rendering settings apart, in a project that holds them', () => {
    const unscattered = { ...scene('b'), rendering: [NO_SCATTERING] };
    const runs = godotRuns([scene('a'), unscattered]);
    expect(runs.map((run) => run.scenes)).toEqual([[scene('a')], [unscattered]]);
    expect(runs[1].options).toEqual({ arguments: [], settings: `[rendering]\n${NO_SCATTERING}\n` });
  });

  it('runs a gl_compatibility scene with an Environment apart from one with none', () => {
    const plain = { ...scene('a'), renderingMethod: 'gl_compatibility' };
    const fogged = { ...scene('b'), renderingMethod: 'gl_compatibility', fog: { fog_density: 0.3 } };
    const runs = godotRuns([plain, fogged]);
    expect(runs.map((run) => run.scenes)).toEqual([[plain], [fogged]]);
  });

  it('runs each set of globals apart, in a project that declares them in order', () => {
    const tint = { name: 'tint', type: 'color', value: 'Color(1, 0, 0, 1)' };
    const noise = {
      name: 'noise',
      type: 'sampler2D',
      texture: { width: 1, height: 1, texels: [[0, 0, 0, 255]] },
    };
    const tinted = { ...scene('b'), globals: [tint, noise] };
    const overridden = { ...tinted, name: 'c', overrides: [{ name: 'tint', value: 'Color(0, 1, 0, 1)' }] };
    const runs = godotRuns([scene('a'), tinted, overridden]);
    expect(runs.map((run) => run.scenes)).toEqual([[scene('a')], [tinted], [overridden]]);
    expect(runs[1].options.settings).toBe(
      '\n[shader_globals]\n\ntint={\n"type": "color",\n"value": Color(1, 0, 0, 1)\n}\n' +
        '\nnoise={\n"type": "sampler2D",\n"value": ""\n}\n'
    );
  });

  it('splits a group into runs of at most SCENES_PER_RUN_AT_MOST scenes, in order', () => {
    const scenes = Array.from({ length: SCENES_PER_RUN_AT_MOST + 1 }, (_, index) => scene(`s${index}`));
    const runs = godotRuns(scenes);
    expect(runs.map((run) => run.scenes.length)).toEqual([SCENES_PER_RUN_AT_MOST, 1]);
    expect(runs.flatMap((run) => run.scenes)).toEqual(scenes);
  });
});
