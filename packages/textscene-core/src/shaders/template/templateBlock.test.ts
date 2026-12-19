import * as THREE from 'three';
import { vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { afterEach, describe, expect, it } from 'vitest';
import { generatedFragmentShader } from '../generatedShader.testkit';
import type { StructValue } from '../language/emitValue.js';
import type { StructMember, StructNode } from '../language/shaderTree.js';
import { TemplateBlock } from './templateBlock.js';
import { drawInSharedView } from './sharedDrawView.js';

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
  const array = (name: string) => (block.writers.get(name) as { array: unknown[] }).array;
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

  it('tracks changed values across std140 column padding and a mutable array element', () => {
    const { block, set, array } = blockOf([
      { name: 'm', type: 'mat3' },
      { name: 'v', type: 'vec2', arraySize: 2 },
    ]);
    const matrix = new THREE.Matrix3();
    const vector = new THREE.Vector2(1, 2);
    set('b.m', matrix);
    array('b.v')[1] = vector;
    const base = block.words().version;
    matrix.elements[4] = 9;
    vector.x = -0;
    expect(block.words().changes).toEqual({ fromVersion: base, first: 0, end: 18 });
    expect(block.words().version).toBe(base + 1);

    vector.x = 0;
    expect(block.words().changes).toEqual({ fromVersion: base + 1, first: 16, end: 18 });
  });

  it('tracks the bits of mutable float lanes, including signed zero and NaN', () => {
    const { set, words, version } = blockOf([{ name: 'v', type: 'vec4' }]);
    const lanes = new Float64Array([Number.NaN, -0, Infinity, -Infinity]);
    set('b.v', lanes);
    const initial = version();

    expect(words()).toEqual([...lanes].map(bitsOf));
    expect(version()).toBe(initial);
    lanes[1] = 0;
    expect(version()).toBe(initial + 1);
    expect(words()[1]).toBe(bitsOf(0));
  });

  it('keeps high bits when a uint vector and a signed vector share the same block', () => {
    const { set, words } = blockOf([
      { name: 'u', type: 'uvec2' },
      { name: 'i', type: 'ivec2' },
    ]);
    set('b.u', new Uint32Array([0xffffffff, 0x80000000]));
    set('b.i', [-1, -7]);

    expect(words()).toEqual([0xffffffff, 0x80000000, 0xffffffff, 0xfffffff9]);
  });

  it('zeros missing lanes when a value changes representation between draws', () => {
    const { set, words } = blockOf([{ name: 'v', type: 'vec4' }]);
    set('b.v', new THREE.Vector4(1, 2, 3, 4));
    expect(words()).toEqual([1, 2, 3, 4].map(bitsOf));
    set('b.v', [5, 6]);
    expect(words()).toEqual([5, 6, 0, 0].map(bitsOf));
    set('b.v', { y: 8 });
    expect(words()).toEqual([0, 8, 0, 0].map(bitsOf));
    set('b.v', null);
    expect(words()).toEqual([0, 0, 0, 0]);
  });

  it('clears unwritten components when the same converter writes a shorter result on a later draw', () => {
    const { set, words, version } = blockOf([{ name: 'v', type: 'vec4' }]);
    const value = {
      count: 4,
      toArray(target: Float64Array, offset: number) {
        for (let i = 0; i < this.count; i++) target[offset + i] = i + 1;
      },
    };
    set('b.v', value);
    expect(words()).toEqual([1, 2, 3, 4].map(bitsOf));
    const initial = version();
    value.count = 1;
    expect(words()).toEqual([1, 0, 0, 0].map(bitsOf));
    expect(version()).toBe(initial + 1);
    value.count = 0;
    expect(words()).toEqual([0, 0, 0, 0]);
  });

  it('zeros all remaining matrix lanes after scalar, vector and missing replacements', () => {
    const { set, words } = blockOf([{ name: 'm', type: 'mat4' }]);
    const full = Array.from({ length: 16 }, (_, index) => index + 1);
    for (const [input, first] of [
      [-0, [-0]],
      [{ y: -2, w: 3 }, [0, -2, 0, 3]],
      [undefined, []],
    ] as const) {
      set('b.m', full);
      expect(words()).toEqual(full.map(bitsOf));
      set('b.m', input);
      const expected = new Array<number>(16).fill(0);
      expected.splice(0, first.length, ...first);
      expect(words()).toEqual(expected.map(bitsOf));
    }
  });

  it('clears partial data from a failed converter before retrying', () => {
    const { set, words, version } = blockOf([{ name: 'v', type: 'vec3' }]);
    set('b.v', [3, 4, 5]);
    const initial = version();
    set('b.v', {
      toArray(target: Float64Array) {
        target[2] = 9;
        throw new Error('could not read vector');
      },
    });
    expect(words).toThrow('could not read vector');
    set('b.v', new THREE.Vector2(3, 4));
    expect(words()).toEqual([3, 4, 0, 0].map(bitsOf));
    expect(version()).toBe(initial + 1);
  });

  it('converts each boolean independently of the previous array element', () => {
    const { array, words } = blockOf([{ name: 'flags', type: 'bvec4', arraySize: 2 }]);
    const values = array('b.flags');
    values[0] = [0, 1, -1, 5];
    values[1] = [true, false];

    expect(words()).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
    values[0] = undefined;
    expect(words()).toEqual([0, 0, 0, 0, 1, 0, 0, 0]);
  });

  it('rereads a larger source matrix into padded columns on every draw', () => {
    const { set, words } = blockOf([{ name: 'm', type: 'mat3' }]);
    const matrix = new THREE.Matrix4().makeScale(2, 3, 4);
    set('b.m', matrix);

    expect(words()).toEqual([2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 4, 0].map(bitsOf));
    matrix.elements[9] = 5;
    expect(words()[9]).toBe(bitsOf(5));
  });

  it('tests boolean array lanes before converting them to numbers', () => {
    const { set, words } = blockOf([{ name: 'flags', type: 'bvec4' }]);
    set('b.flags', ['0', {}, '', Number.NaN]);

    expect(words()).toEqual([1, 1, 0, 0]);
    set('b.flags', new BigInt64Array([0n, 1n, -1n]));
    expect(words()).toEqual([0, 1, 1, 0]);
  });

  it('keeps the truth values of a boolean vector held in elements', () => {
    const { set, words } = blockOf([{ name: 'flags', type: 'bvec4' }]);
    set('b.flags', { elements: ['0', {}, '', 0n] });

    expect(words()).toEqual([1, 1, 0, 0]);
  });

  it('does not borrow a missing matrix row from the next column', () => {
    const { set, words } = blockOf([{ name: 'm', type: 'mat4' }]);
    set('b.m', new THREE.Matrix3().set(1, 2, 3, 4, 5, 6, 7, 8, 9));

    expect(words()).toEqual([1, 4, 7, 0, 2, 5, 8, 0, 3, 6, 9, 0, 0, 0, 0, 0].map(bitsOf));
  });

  it('reads a partial flat list of elements in column order', () => {
    const { set, words } = blockOf([{ name: 'm', type: 'mat3' }]);
    set('b.m', { elements: [1, 2, 3, 4, 5, 6] });

    expect(words()).toEqual([1, 2, 3, 0, 4, 5, 6, 0, 0, 0, 0, 0].map(bitsOf));
  });

  it('rereads a colour in an array of structs after an in-place edit', () => {
    const { array, words } = blockOf([{ name: 'lights', type: 'Light', arraySize: 2 }]);
    const color = new THREE.Color(0.25, 0.5, 1);
    array('b.lights.color')[1] = color;

    expect(words().slice(4)).toEqual([0.25, 0.5, 1, 0].map(bitsOf));
    color.g = 0.75;
    expect(words()[5]).toBe(bitsOf(0.75));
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

describe('TemplateBlock in a shared view', () => {
  afterEach(() => drawInSharedView(null));
  const material = new THREE.MeshBasicMaterial();
  const drawOf = (block: TemplateBlock, drawn: THREE.Material) => [
    ...block.node.wordsOf({ material: drawn } as never)!.words,
  ];

  it('keeps the packing of the last draw of the same material in the view', () => {
    const { block, set } = blockOf([{ name: 'count', type: 'uint' }]);
    drawInSharedView(1);
    set('b.count', 7);
    drawOf(block, material);

    set('b.count', 9);

    expect(drawOf(block, material)).toEqual([7, 0, 0, 0]);
  });

  it('packs again for another material in the view', () => {
    const { block, set } = blockOf([{ name: 'count', type: 'uint' }]);
    drawInSharedView(1);
    drawOf(block, material);

    set('b.count', 9);

    expect(drawOf(block, new THREE.MeshBasicMaterial())).toEqual([9, 0, 0, 0]);
  });

  it('packs each draw outside a shared view', () => {
    const { block, set } = blockOf([{ name: 'count', type: 'uint' }]);
    drawOf(block, material);

    set('b.count', 9);

    expect(drawOf(block, material)).toEqual([9, 0, 0, 0]);
  });
});
