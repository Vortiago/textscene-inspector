import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { ScopedReference } from '../../resources/reading';
import { treeOf } from '../../shaders/language/parsedTree.testkit';
import { GODOT_SAMPLING } from '../../shaders/uniforms/samplerState';
import { bindParameters } from '../../shaders/uniforms/transpiledUniform';
import { clearUnboundSamplers, elementsOf, samplerValues, texturesOutcome } from './samplerValues';

const reference = (ref: string) => ({ ref }) as unknown as ScopedReference;

describe('elementsOf', () => {
  it('reports a single texture under the sampler name', () => {
    const stars = reference('ExtResource("1")');
    expect(elementsOf('stars', stars)).toEqual([['stars', stars]]);
  });

  it('reports each element of a sampler array under its index, an empty one as null', () => {
    const first = reference('ExtResource("1")');
    expect(elementsOf('layers', [first, null])).toEqual([
      ['layers[0]', first],
      ['layers[1]', null],
    ]);
  });
});

describe('samplerValues', () => {
  it('gives a sampler array every element in order, null where none loaded', () => {
    const second = new THREE.Texture();
    const loaded = new Map([['layers[1]', second]]);
    const references = { layers: [reference('a'), reference('b')] };
    expect(samplerValues(references, loaded)).toEqual({ layers: [null, second] });
  });

  it('ignores a late report for an array position the material cleared', () => {
    const first = new THREE.Texture();
    const loaded = new Map([
      ['layers[0]', first],
      ['layers[1]', new THREE.Texture()],
    ]);
    const references = { layers: [reference('a'), null, reference('c')] };
    expect(samplerValues(references, loaded)).toEqual({ layers: [first, null, null] });
  });

  it('leaves out a single sampler whose texture has not loaded (edge case)', () => {
    expect(samplerValues({ stars: reference('a') }, new Map())).toEqual({});
  });
});

describe('clearUnboundSamplers', () => {
  it('clears only the material scalar that reported no texture', () => {
    const declarations = treeOf(`shader_type spatial;
      uniform sampler3D volume;
      uniform sampler2D layers[2];
      uniform sampler2D loaded;
      uniform sampler2D unrelated;
      global uniform sampler2D project;
      instance uniform float strength;`);
    const parameters = bindParameters(declarations, { usesLinearColors: false, sampling: GODOT_SAMPLING });
    const writes = new Map([...parameters].map(([name, uniform]) => [name, vi.spyOn(uniform, 'set')]));
    const empty = { texture: null };
    clearUnboundSamplers(
      parameters,
      new Map<string, { texture: THREE.Texture | null }>([
        ['volume', empty],
        ['layers[1]', empty],
        ['loaded', { texture: new THREE.Texture() }],
        ['project', empty],
        ['strength', empty],
      ])
    );
    expect(writes.get('volume')).toHaveBeenCalledWith(undefined);
    for (const [name, write] of writes) if (name !== 'volume') expect(write).not.toHaveBeenCalled();
    for (const uniform of parameters.values()) uniform.dispose?.();
  });
});

describe('texturesOutcome', () => {
  const loaded = { isArriving: false, isMissing: false };
  const missing = { isArriving: false, isMissing: true };

  it('is arriving for a slot that has not reported', () => {
    expect(texturesOutcome(['texture_albedo'], new Map())).toBe('arriving');
  });

  it('is arriving for a texture still on its way, even beside one that never draws', () => {
    const states = new Map([
      ['texture_albedo', { isArriving: true, isMissing: false }],
      ['texture_normal', missing],
    ]);
    expect(texturesOutcome(['texture_albedo', 'texture_normal'], states)).toBe('arriving');
  });

  it('is settled once each slot has its texture', () => {
    expect(texturesOutcome(['texture_albedo'], new Map([['texture_albedo', loaded]]))).toBe('settled');
  });

  it('is missing once a slot settles on a texture that never draws', () => {
    expect(texturesOutcome(['texture_albedo'], new Map([['texture_albedo', missing]]))).toBe('missing');
  });

  it('is settled for a shader with no slot', () => {
    expect(texturesOutcome([], new Map())).toBe('settled');
  });
});
