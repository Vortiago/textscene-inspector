import { describe, expect, it } from 'vitest';
import { DEFAULT_PARTICLES_SHADER } from '../../godot/rendering/materials/defaultParticlesShader';
import { compileParticles } from './compileParticles';
import { disposeParticles } from './transpileParticles';

const compiled = (code: string) => compileParticles(code, { file: 'res://p.gdshader' });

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

  it('refuses a shader Godot refuses, with its message (error case)', () => {
    const compile = compiled('shader_type particles;\nvoid process() { COLOR = 1; }');
    expect(compile).toHaveProperty('refusal');
  });
});
