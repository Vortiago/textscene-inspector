import { describe, expect, it } from 'vitest';
import { parsedShader } from '../language/parseShader';
import { readsEmitResult } from './emitResultReads';

const treeOf = (process: string) =>
  parsedShader(`shader_type particles;\nvoid process() {\n${process}\n}\n`).tree;

const EMIT = 'emit_subparticle(TRANSFORM, VELOCITY, vec4(0.0), vec4(0.0), FLAG_EMIT_POSITION)';

describe('readsEmitResult', () => {
  it('is false for a call that stands as a statement, as ParticleProcessMaterial writes it', () => {
    expect(readsEmitResult(treeOf(`\t${EMIT};`))).toBe(false);
  });

  it('is true for a call whose answer a branch reads', () => {
    expect(readsEmitResult(treeOf(`\tif (${EMIT}) { COLOR = vec4(1.0); }`))).toBe(true);
  });

  it('is true for an answer kept in a variable inside a loop (edge case)', () => {
    expect(readsEmitResult(treeOf(`\tfor (int i = 0; i < 3; i++) { bool kept = ${EMIT}; }`))).toBe(true);
  });

  it('is true for a call a `for` reads as its condition (edge case)', () => {
    expect(readsEmitResult(treeOf(`\tfor (int i = 0; ${EMIT}; i++) { break; }`))).toBe(true);
  });

  it('is false for a shader that never emits', () => {
    expect(readsEmitResult(treeOf('\tCOLOR = vec4(1.0);'))).toBe(false);
  });
});
