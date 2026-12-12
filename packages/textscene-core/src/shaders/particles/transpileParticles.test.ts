import { describe, expect, it } from 'vitest';
import { transpileParticles, disposeParticles, type EmissionRoles } from './transpileParticles';

const EMITTING_SHADER = `shader_type particles;
void process() {
	emit_subparticle(TRANSFORM, VELOCITY, COLOR, CUSTOM, FLAG_EMIT_POSITION | FLAG_EMIT_VELOCITY);
}`;

const stepOf = (roles: EmissionRoles) =>
  transpileParticles(EMITTING_SHADER, { file: 'res://p.gdshader', roles });

describe('transpileParticles', () => {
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
