import { describe, expect, it } from 'vitest';
import { DEFAULT_PARTICLES_SHADER } from '../../godot/rendering/materials/defaultParticlesShader';
import { compileParticles } from './compileParticles';
import type { MemberValues } from './structWords';
import { disposeParticles } from './transpileParticles';

const ATTRACTORS_AT = 36;
const COLLIDERS_AT = 804;
const STRUCT_WORDS = 24;

function frameWordsOf(frame: MemberValues, into?: Uint32Array): Uint32Array {
  const compile = compileParticles(DEFAULT_PARTICLES_SHADER, { file: 'res://p.gdshader' });
  if (!('particles' in compile)) throw new Error(`expected a step, got ${JSON.stringify(compile)}`);
  const words = compile.particles.frameWords(frame, into);
  disposeParticles(compile.particles);
  return words;
}

describe('structWords', () => {
  it('sizes FrameParams as std430 does, with 32 attractors and 32 colliders', () => {
    expect(frameWordsOf({}).length).toBe(COLLIDERS_AT + 32 * STRUCT_WORDS);
  });

  it('writes the second attractor one Attractor stride after the first', () => {
    const words = frameWordsOf({ attractors: [{ type: 1 }, { type: 2, texture_index: 5 }] });
    const second = ATTRACTORS_AT + STRUCT_WORDS;
    expect([words[ATTRACTORS_AT + 19], words[second + 19], words[second + 20]]).toEqual([1, 2, 5]);
  });

  it('writes an attractor float as a float at its member offset', () => {
    const words = frameWordsOf({ attractors: [{ strength: 2.5, extents: [1, 2, 3] }] });
    const floats = new Float32Array(words.buffer);
    expect([...floats.subarray(ATTRACTORS_AT + 16, ATTRACTORS_AT + 19)]).toEqual([1, 2, 3]);
    expect(floats[ATTRACTORS_AT + 21]).toBe(2.5);
  });

  it('writes a collider after the whole attractor array', () => {
    const words = frameWordsOf({ colliders: [{ type: 3, texture_index: 4 }] });
    expect([words[COLLIDERS_AT + 19], words[COLLIDERS_AT + 20]]).toEqual([3, 4]);
  });

  it('writes a matrix member of an element as its 16 lanes', () => {
    const transform = Array.from({ length: 16 }, (_, lane) => lane + 1);
    const words = frameWordsOf({ colliders: [{ transform }] });
    const floats = new Float32Array(words.buffer);
    expect([...floats.subarray(COLLIDERS_AT, COLLIDERS_AT + 16)]).toEqual(transform);
  });

  it('leaves the elements past the given ones zero', () => {
    const words = frameWordsOf({ attractors: [{ type: 2 }] });
    const rest = words.subarray(ATTRACTORS_AT + STRUCT_WORDS, COLLIDERS_AT);
    expect(rest.every((word) => word === 0)).toBe(true);
  });

  it('refuses more elements than the array holds (error case)', () => {
    expect(() => frameWordsOf({ attractors: Array.from({ length: 33 }, () => ({})) })).toThrow(
      /expected at most 32 attractors, got 33/
    );
  });

  it('writes into kept words, zeroing what the new values leave out', () => {
    const kept = frameWordsOf({ attractors: [{ type: 1 }] });
    const words = frameWordsOf({ colliders: [{ type: 3 }] }, kept);

    expect(words).toBe(kept);
    expect([words[ATTRACTORS_AT + 19], words[COLLIDERS_AT + 19]]).toEqual([0, 3]);
  });
});
