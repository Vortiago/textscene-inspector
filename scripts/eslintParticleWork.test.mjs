import { describe, expect, it } from 'vitest';
import { reportedOn } from './eslintGuardHarness.mjs';

const ROOT = 'packages/textscene-core/src/';
const NODE = ROOT + 'nodes/2d/particles/gpuparticles2d/ParticleEmitter.tsx';

describe('GPU particle work', () => {
  it.each([
    "import { FrameStepper as Step } from './frameStepper'",
    "import { ParticleProcess } from '../../shaders/particles/particleProcess'",
    "import { settleShaderParticles as run } from './shaderSettle'",
    'new gpu.ShaderParticles(shader, input)',
    "new gpu['ParticleProcess'](shader)",
    'module.settleShaderParticles(gl, shader, input, signal)',
    "module['settleShaderParticles'](gl, shader, input, signal)",
  ])('rejects a node bypassing the view and activity checks with %s', async (code) => {
    expect(await reportedOn(code, NODE)).toEqual(['no-restricted-syntax']);
  });

  it.each(['nodes/shared/step.ts', 'r3f/canvasShader/step.ts', 'r3f/textureAtlas/step.tsx'])(
    'keeps both particle and core guards in the overlapping lint scope of %s',
    async (file) => {
      expect(await reportedOn('new gpu.ParticleProcess()', ROOT + file)).toEqual(['no-restricted-syntax']);
      expect(await reportedOn("step.node.type === 'Skeleton3D'", ROOT + file)).toEqual([
        'no-restricted-syntax',
      ]);
    }
  );

  it('allows the shared scheduler, the underlying process, types and the public shader package', async () => {
    const call = 'module.settleShaderParticles(gl, shader, input, signal)';
    expect(await reportedOn(call, ROOT + 'nodes/shared/gpuparticles/useSettledParticles.tsx')).toEqual([]);
    expect(
      await reportedOn('new gpu.ParticleProcess()', ROOT + 'r3f/particlesShader/shaderSettle.ts')
    ).toEqual([]);
    expect(await reportedOn("import type { ShaderParticles } from './shaderSettle'", NODE)).toEqual([]);
    expect(await reportedOn("import { type FrameStepper } from './frameStepper'", NODE)).toEqual([]);
    expect(await reportedOn('useSettledParticles(request)', NODE)).toEqual([]);
    expect(
      await reportedOn('new gpu.ParticleProcess()', ROOT + 'shaders/particles/particleProcess.ts')
    ).toEqual([]);
  });
});
