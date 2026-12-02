import * as THREE from 'three';
import { vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { generatedFragmentShader } from '../generatedShader.testkit';
import type { StructValue } from '../language/emitValue.js';
import type { StructMember, StructNode } from '../language/shaderTree.js';
import { TemplateBlock } from './templateBlock.js';
import type { WrittenArray } from './templateUniforms.js';

const POSITION = { file: 't.glsl', line: 1, column: 1 };

const LIGHT: StructNode = {
  kind: 'struct',
  name: 'Light',
  members: [
    { name: 'color', type: 'vec3' },
    { name: 'energy', type: 'float' },
  ],
  position: POSITION,
};

const structOf = (type: string) => (type === 'Light' ? LIGHT : undefined);

function blockOf(members: readonly StructMember[]) {
  const block = new TemplateBlock('b', members, structOf);
  const set = (name: string, value: unknown) => {
    (block.writers.get(name) as { value: unknown }).value = value;
  };
  const array = (name: string) => (block.writers.get(name) as WrittenArray).array;
  const words = () => [...block.node.wordsOf({} as never)!.words];
  const version = () => block.node.wordsOf({} as never)!.version;
  return { block, set, array, words, version };
}

const bitsOf = (value: number) => new Uint32Array(new Float32Array([value]).buffer)[0]!;

describe('TemplateBlock', () => {
  it('writes each member at its std140 offset, a float as its bits', () => {
    const { set, words } = blockOf([
      { name: 'size', type: 'vec2' },
      { name: 'count', type: 'uint' },
      { name: 'flag', type: 'bool' },
    ]);

    set('b.size', new THREE.Vector2(0.5, 2));
    set('b.count', 7);
    set('b.flag', true);

    expect(words()).toEqual([bitsOf(0.5), bitsOf(2), 7, 1]);
  });

  it("writes a matrix's columns a slot each", () => {
    const { set, words } = blockOf([{ name: 'm', type: 'mat3' }]);

    set('b.m', new THREE.Matrix3().set(1, 2, 3, 4, 5, 6, 7, 8, 9));

    expect(words()).toEqual([1, 4, 7, 0, 2, 5, 8, 0, 3, 6, 9, 0].map(bitsOf));
  });

  it('writes a value the caller changes in place after setting it', () => {
    const { block, words } = blockOf([{ name: 'size', type: 'vec2' }]);

    (block.writers.get('b.size') as { value: THREE.Vector2 }).value.set(3, 4);

    expect(words().slice(0, 2)).toEqual([bitsOf(3), bitsOf(4)]);
  });

  it('moves its version only when a member changes', () => {
    const { set, version } = blockOf([{ name: 'count', type: 'uint' }]);
    set('b.count', 1);
    const first = version();

    const unchanged = version();
    set('b.count', 2);

    expect([unchanged - first, version() - first]).toEqual([0, 1]);
  });

  it('writes each array element at its stride, and zeros for one no binding wrote', () => {
    const { array, words } = blockOf([{ name: 'counts', type: 'uint', arraySize: 2 }]);

    array('b.counts').splice(0, 1, 5);

    expect(words()).toEqual([5, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('writes a member of each element of a struct array', () => {
    const { array, words } = blockOf([{ name: 'lights', type: 'Light', arraySize: 2 }]);

    array('b.lights.energy').splice(0, 2, 1, 2);

    expect([words()[3], words()[7]]).toEqual([bitsOf(1), bitsOf(2)]);
  });

  it('reads a member from its slot of the block, not from a uniform three uploads', () => {
    const { block } = blockOf([
      { name: 'size', type: 'vec2' },
      { name: 'energy', type: 'float' },
    ]);
    const energy = (block.value as StructValue).members.get('energy') as Node;

    const text = generatedFragmentShader(vec4(energy as never) as unknown as Node);

    expect([/uvec4 nodeUniform\d+\[1\]/.test(text), /\bfloat nodeUniform/.test(text)]).toEqual([true, false]);
  });
});
