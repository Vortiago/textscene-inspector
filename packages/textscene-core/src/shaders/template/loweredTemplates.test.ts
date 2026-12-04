import { describe, expect, it } from 'vitest';
import { godotTemplateOf, PARTICLES_EMISSION_TEMPLATE, PARTICLES_STEP_TEMPLATE } from './loweredTemplates';
import { templateText } from './templateText';

describe('lowered particles templates', () => {
  it('step with no atomic, which WebGL 2 lacks', () => {
    expect(templateText(PARTICLES_STEP_TEMPLATE)).not.toContain('atomicAdd');
    expect(templateText(PARTICLES_EMISSION_TEMPLATE)).not.toContain('atomicAdd');
  });

  it('take the emission at the particle index from the end of the source buffer', () => {
    expect(templateText(PARTICLES_STEP_TEMPLATE)).toContain(
      'int src_index = src_particles.particle_count - 1 - int(index);'
    );
  });

  it('capture the emission of the call the host names', () => {
    expect(templateText(PARTICLES_EMISSION_TEMPLATE)).toContain(
      'if (emission_calls == params.emission_wanted) {'
    );
  });

  it('refuse every call after the one the host names, so a loop that emits until refused ends', () => {
    expect(templateText(PARTICLES_EMISSION_TEMPLATE)).toContain(
      'return emission_calls++ <= params.emission_wanted;'
    );
  });

  it("read Godot's defines for the file each lowers", () => {
    expect(godotTemplateOf(PARTICLES_STEP_TEMPLATE)).toBe('particles.glsl');
  });

  it("hand Godot's own files on as they are (edge case)", () => {
    expect(godotTemplateOf('particles_copy.glsl')).toBe('particles_copy.glsl');
    expect(templateText('particles_copy.glsl')).toContain('#[compute]');
  });

  it('reads no file that is neither a Godot template nor a lowered one (error case)', () => {
    expect(templateText('missing.glsl')).toBeUndefined();
  });
});
