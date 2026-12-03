import { describe, expect, it } from 'vitest';
import { DEFAULT_PARTICLES_SHADER } from '../../../../godot/rendering/materials/defaultParticlesShader';
import type { Read } from '../../../../resources/reading';
import type { ProcessMaterial } from '../../../../resources/materials/particleprocessmaterial';
import type { ShaderText } from '../../../../resources/materials/shadermaterial/types';
import { processMaterialOf } from './processMaterial';

const BUILT_IN = { emission: {}, simulation: {} } as unknown as ProcessMaterial;
const SHADER: ShaderText = {
  code: 'shader_type particles;',
  file: 'res://p.gdshader',
  parameters: {},
  textures: {},
};

const loaded = <T>(value: T): Read<T> => ({ status: 'loaded', value });
const NONE: Read<never> = { status: 'none', value: null };
const PENDING: Read<never> = { status: 'pending', value: null };
const WRONG_TYPE: Read<never> = { status: 'unavailable', value: null, reason: 'wrong-type' };
const UNDECODABLE: Read<never> = { status: 'unavailable', value: null, reason: 'undecodable' };
const MISSING_FILE: Read<never> = { status: 'unavailable', value: null, reason: 'missing-file' };

describe('processMaterialOf', () => {
  it('steps a ParticleProcessMaterial on the CPU', () => {
    expect(processMaterialOf(loaded(BUILT_IN), WRONG_TYPE)).toEqual({ builtIn: BUILT_IN });
  });

  it("steps a particles ShaderMaterial's shader", () => {
    expect(processMaterialOf(WRONG_TYPE, loaded(SHADER))).toEqual({ shader: SHADER });
  });

  it("steps Godot's default shader for no process material", () => {
    expect(processMaterialOf(NONE, NONE)).toMatchObject({ shader: { code: DEFAULT_PARTICLES_SHADER } });
  });

  it("steps Godot's default shader for a material that steps no particle (edge case)", () => {
    expect(processMaterialOf(WRONG_TYPE, UNDECODABLE)).toMatchObject({
      shader: { code: DEFAULT_PARTICLES_SHADER },
    });
  });

  it('steps nothing for a material file that cannot be read (error case)', () => {
    expect(processMaterialOf(MISSING_FILE, MISSING_FILE)).toBeNull();
  });

  it('steps nothing for a ParticleProcessMaterial the previewer cannot decode (error case)', () => {
    expect(processMaterialOf(UNDECODABLE, WRONG_TYPE)).toBeNull();
  });

  it('waits while the material loads', () => {
    expect(processMaterialOf(PENDING, PENDING)).toBeNull();
  });
});
