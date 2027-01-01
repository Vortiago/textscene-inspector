import { describe, expect, it } from 'vitest';
import { DEFAULT_PARTICLES_SHADER } from '../../godot/rendering/materials/defaultParticlesShader';
import { srgbToLinear } from '../../godot/math/color';
import { variant } from '../../godot/variant/value/variant';
import { compileParticles } from './compileParticles';
import type { Value } from '../language/emitValue';
import type { Renderer } from '../preprocessor/renderingMethod';
import type { TranspiledUniform } from '../uniforms/transpiledUniform';
import { wordsOf } from '../uniforms/uniformNodes.testkit';
import { disposeParticles } from './transpileParticles';

const compiled = (code: string) => compileParticles(code, { file: 'res://p.gdshader' });

function stepOf(declaration: string, renderingMethod: Renderer) {
  const code = `shader_type particles;\n${declaration}\nvoid process() {}`;
  const compile = compileParticles(code, { renderingMethod });
  if (!('particles' in compile)) throw new Error(`expected a step, got ${JSON.stringify(compile)}`);
  return compile;
}

describe('compileParticles', () => {
  it("lays out each particle as Godot's ParticleData: a transform, velocity, flags, colour and custom", () => {
    const compile = compiled(DEFAULT_PARTICLES_SHADER);
    if (!('particles' in compile)) throw new Error(`expected a step, got ${JSON.stringify(compile)}`);
    const { particleLayout, element } = compile.particles;
    expect([particleLayout.stride, element.texels]).toEqual([28, 7]);
    expect(Object.fromEntries(particleLayout.offsets)).toEqual({
      xform: 0,
      velocity: 16,
      flags: 19,
      color: 20,
      custom: 24,
    });
    disposeParticles(compile.particles);
  });

  it("writes a frame's members at Godot's FrameParams offsets, as floats and words", () => {
    const compile = compiled(DEFAULT_PARTICLES_SHADER);
    if (!('particles' in compile)) throw new Error(`expected a step, got ${JSON.stringify(compile)}`);
    const words = compile.particles.frameWords({ delta: 0.5, frame: 3 });
    expect([new Float32Array(words.buffer)[7], words[8]]).toEqual([0.5, 3]);
    disposeParticles(compile.particles);
  });

  it('names the sampler of each texture parameter', () => {
    const compile = compiled(
      'shader_type particles;\nuniform sampler2D ramp;\nvoid process() { COLOR = texture(ramp, vec2(0.5)); }'
    );
    if (!('particles' in compile)) throw new Error(`expected a step, got ${JSON.stringify(compile)}`);
    expect(Object.keys(compile.samplers)).toEqual(['ramp']);
    disposeParticles(compile.particles);
  });

  it.each([
    ['forward_plus', srgbToLinear(0.5)],
    ['mobile', srgbToLinear(0.5)],
    ['gl_compatibility', 0.5],
  ] as const)('holds a source colour in the numbers of %s', (renderingMethod, red) => {
    const { particles } = stepOf('uniform vec4 tint : source_color;', renderingMethod);
    const tint = particles.parameters.get('tint')! as TranspiledUniform & { value: Value };
    tint.set(variant('COLOR', { r: 0.5, g: 0, b: 0, a: 1 }));
    expect(new Float32Array(wordsOf(tint.value).slice(0, 1).buffer)[0]).toBeCloseTo(red, 5);
    disposeParticles(particles);
  });

  it.each([
    ['forward_plus', true],
    ['mobile', true],
    ['gl_compatibility', false],
  ] as const)('has a source colour sampler decode under %s: %s', (renderingMethod, decodesSrgb) => {
    const { particles, samplers } = stepOf('uniform sampler2D tint : source_color;', renderingMethod);
    expect(samplers).toMatchObject({ tint: { decodesSrgb } });
    disposeParticles(particles);
  });

  it('refuses a shader Godot refuses, with its message (error case)', () => {
    const compile = compiled('shader_type particles;\nvoid process() { COLOR = 1; }');
    expect(compile).toHaveProperty('refusal');
  });
});
