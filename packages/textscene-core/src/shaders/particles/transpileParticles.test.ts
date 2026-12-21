import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit';
import { particleProcessMaterialShader } from './particleProcessMaterialShader';
import { transpileParticles, disposeParticles, type EmissionRoles } from './transpileParticles';

const EMITTING_SHADER = `shader_type particles;
void process() {
	emit_subparticle(TRANSFORM, VELOCITY, COLOR, CUSTOM, FLAG_EMIT_POSITION | FLAG_EMIT_VELOCITY);
}`;

const stepOf = (roles: EmissionRoles) =>
  transpileParticles(EMITTING_SHADER, { file: 'res://p.gdshader', roles });

describe('transpileParticles', () => {
  it('builds the initial colour ramp sampled at rand_from_seed in a ParticleProcessMaterial', () => {
    const { code } = particleProcessMaterialShader({
      properties: {},
      textureClasses: { color_initial_ramp: 'GradientTexture1D' },
    });
    const particles = transpileParticles(code);
    try {
      expect(particles.parameters.has('color_initial_ramp')).toBe(true);
      const { vertex } = generatedMaterialProgram(particles.draw.mesh.material);
      expect(vertex).toContain('sampler2D');
      expect(vertex).toMatch(/texture(?:Lod)?\(/);
    } finally {
      disposeParticles(particles);
    }
  });

  it("captures the emissions of an emitter with a sub-emitter in a pass that writes each particle's element", () => {
    const particles = stepOf({ isParent: true, isSubEmitter: false });
    expect(particles.emissionCapture?.target).toEqual(particles.element);
    expect(particles.emissionCapture?.uniforms.has('params.emission_wanted')).toBe(true);
    disposeParticles(particles);
  });

  it('steps an emitter that is both a sub-emitter and the parent of another (edge case)', () => {
    const particles = stepOf({ isParent: true, isSubEmitter: true });
    expect(particles.emissionCapture).not.toBeNull();
    disposeParticles(particles);
  });

  it('captures no emission for an emitter with no sub-emitter (edge case)', () => {
    const particles = stepOf({ isParent: false, isSubEmitter: true });
    expect(particles.emissionCapture).toBeNull();
    disposeParticles(particles);
  });
});
