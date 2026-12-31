import { describe, expect, it } from 'vitest';
import { variant } from '../../godot/variant/value/variant';
import { overrideVariants, projectGlobalTextures } from './globalOverrides';

describe('overrideVariants', () => {
  it('reads each value that names no resource as its Variant', () => {
    expect(overrideVariants({ amount: '0.75', noise: 'ExtResource("1_tex")' })).toEqual(
      new Map([['amount', variant('FLOAT', 0.75)]])
    );
  });
});

describe('projectGlobalTextures', () => {
  it("names the file of each texture global the project sets, as a sampler of the global's kind", () => {
    const shader = projectGlobalTextures([
      { name: 'noise', type: 'sampler3D', value: variant('STRING', 'res://noise.tres') },
      { name: 'empty', type: 'sampler2D', value: variant('STRING', '') },
      { name: 'amount', type: 'float', value: variant('FLOAT', 1) },
    ]);
    expect([Object.keys(shader.references), shader.samplers]).toEqual([
      ['noise'],
      { noise: { kind: 'volume', decodesSrgb: false } },
    ]);
  });

  it.each([
    ['sampler2DArray', 'layers'],
    ['samplerCube', 'cube'],
    ['samplerExternalOES', 'flat'],
  ] as const)('reads a %s global as a %s texture', (type, kind) => {
    const shader = projectGlobalTextures([{ name: 'g', type, value: variant('STRING', 'res://g.png') }]);
    expect(shader.samplers['g']!.kind).toBe(kind);
  });
});
