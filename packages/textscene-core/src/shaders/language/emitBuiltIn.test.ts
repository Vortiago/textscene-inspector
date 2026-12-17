import { describe, expect, it } from 'vitest';
import { canEmitBuiltIn } from './emitBuiltIn.js';
import { instruction, signatureInstruction } from './instructions.js';

const rowOf = (name: string, types: readonly string[]) => {
  const row = signatureInstruction(name, types);
  if (!row) throw new Error(`expected a row ${name}(${types.join(',')}), got none`);
  return row;
};

describe('canEmitBuiltIn', () => {
  it('emits a texture call', () => {
    expect(canEmitBuiltIn('texture', rowOf('texture', ['sampler2D', 'vec2']))).toBe(true);
  });

  it('emits a function three/tsl has', () => {
    expect(canEmitBuiltIn('sin', rowOf('sin', ['float']))).toBe(true);
  });

  it('emits a function three/tsl spells otherwise', () => {
    expect(canEmitBuiltIn('inversesqrt', rowOf('inversesqrt', ['float']))).toBe(true);
  });

  it('emits a composite of a row with types', () => {
    expect(canEmitBuiltIn('modf', rowOf('modf', ['float', 'float']))).toBe(true);
  });

  it('refuses a name no texture call, composite or three/tsl function covers', () => {
    expect(canEmitBuiltIn('noSuchFunction', rowOf('sin', ['float']))).toBe(false);
  });

  it('refuses a row with no argument types, which has no composite', () => {
    const variableRow = instruction('spatial.global.TIME')!;
    expect(variableRow.args).toBeUndefined();
    expect(canEmitBuiltIn('noSuchFunction', variableRow)).toBe(false);
  });
});
