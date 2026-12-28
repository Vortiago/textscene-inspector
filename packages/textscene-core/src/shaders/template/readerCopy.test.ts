import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BlockInputs, copyUniformValue, ReaderArray, ReaderCopy } from './readerCopy.js';

describe('copyUniformValue', () => {
  it('separates a material matrix from its source and restores the copy after a host edit', () => {
    const scene = new THREE.Matrix4().makeScale(1, 2, 3);
    const own = copyUniformValue(scene, undefined) as THREE.Matrix4;
    expect(own).not.toBe(scene);
    expect(own).toEqual(scene);
    own.identity();
    expect(scene).not.toEqual(own);
    expect(copyUniformValue(scene, own)).toBe(own);
    expect(own).toEqual(scene);
  });

  it('replaces a scratch value of the wrong type without changing it', () => {
    const previous = new THREE.Vector2(1, 2);
    const source = new THREE.Vector3(3, 4, 5);
    const copy = copyUniformValue(source, previous);
    expect(copy).toEqual(source);
    expect(copy).not.toBe(source);
    expect(previous.toArray()).toEqual([1, 2]);
  });

  it('drops an old vector when the input is missing or zero', () => {
    const previous = new THREE.Vector2(1, 2);
    expect(copyUniformValue(null, previous)).toBeNull();
    expect(copyUniformValue(undefined, previous)).toBeUndefined();
    expect(copyUniformValue(0, previous)).toBe(0);
    expect(previous.toArray()).toEqual([1, 2]);
  });
});

describe('BlockInputs', () => {
  it('keeps separate copies of a shared vector and reuses them on the next fill', () => {
    const source = new BlockInputs();
    const vector = new THREE.Vector2(1, 2);
    source.values.push(vector);
    source.arrays.push([vector]);
    const snapshot = new BlockInputs(source);
    snapshot.copy(source);
    const value = snapshot.values[0];
    const element = snapshot.arrays[0]![0];

    vector.set(3, 4);
    expect(value).toEqual(new THREE.Vector2(1, 2));
    expect(element).toEqual(value);
    expect(element).not.toBe(value);
    snapshot.copy(source);
    expect(snapshot.values[0]).toBe(value);
    expect(snapshot.arrays[0]![0]).toBe(element);
    expect(value).toEqual(vector);
    expect(element).toEqual(vector);
  });

  it('replaces an incompatible vector instead of losing the extra lane', () => {
    const source = new BlockInputs();
    source.values.push(new THREE.Vector2(1, 2));
    const snapshot = new BlockInputs(source);
    snapshot.copy(source);

    const wider = new THREE.Vector3(3, 4, 5);
    source.values[0] = wider;
    snapshot.copy(source);
    expect(snapshot.values[0]).toEqual(wider);
    expect(snapshot.values[0]).not.toBe(wider);
  });

  it('clears missing values and drops stale tails when the next fill is shorter', () => {
    const source = new BlockInputs();
    source.values.push(1, 2);
    source.arrays.push([3, 4], [5]);
    const snapshot = new BlockInputs(source);
    snapshot.copy(source);

    source.values.splice(0, 2, null);
    source.arrays[0]!.splice(0, 2, undefined);
    source.arrays[1]!.pop();
    snapshot.copy(source);
    expect(snapshot.values).toStrictEqual([null]);
    expect(snapshot.arrays).toStrictEqual([[undefined], []]);
  });
});

describe('ReaderCopy', () => {
  it('keeps host edits for the whole draw and restores the pass on the next draw', () => {
    const pass = new BlockInputs();
    pass.values.push(2);
    pass.arrays.push([3]);
    const reader = new ReaderCopy(2, pass);
    reader.start(0, pass);
    expect(reader.words.slots).toBe(2);
    expect(reader.inputs.values).toEqual([2]);
    reader.inputs.values[0] = 7;
    reader.inputs.arrays[0]![0] = 8;

    reader.start(0, pass);
    expect(reader.inputs.values).toEqual([7]);
    expect(reader.inputs.arrays).toEqual([[8]]);
    reader.start(1, pass);
    expect(reader.inputs.values).toEqual([2]);
    expect(reader.inputs.arrays).toEqual([[3]]);
  });

  it('reuses its own vector when a host replaces a named value', () => {
    const pass = new BlockInputs();
    const vector = new THREE.Vector2(1, 2);
    pass.values.push(vector);
    const reader = new ReaderCopy(1, pass);
    reader.start(1, pass);
    const original = reader.inputs.values[0];
    const replacement = new THREE.Vector2(3, 4);
    reader.inputs.values[0] = replacement;

    vector.set(5, 6);
    reader.start(2, pass);
    expect(replacement.toArray()).toEqual([3, 4]);
    expect(reader.inputs.values[0]).toBe(original);
    expect(original).toEqual(vector);
    expect(original).not.toBe(vector);
  });

  it('retries the same draw after a read-only element prevented the copy', () => {
    const pass = new BlockInputs();
    pass.arrays.push([1]);
    const reader = new ReaderCopy(1, pass);
    reader.start(1, pass);
    const held = reader.inputs.arrays[0]!;
    Object.defineProperty(held, 0, { writable: false });
    pass.arrays[0]![0] = 2;

    expect(() => reader.start(2, pass)).toThrow(TypeError);
    expect(reader.draw).toBe(1);
    Object.defineProperty(held, 0, { writable: true });
    reader.start(2, pass);
    expect(held).toEqual([2]);
  });
});

describe('ReaderArray', () => {
  it('keeps the sealed array on just the selected field and returns edits to its draw', () => {
    const direct = new BlockInputs();
    const held = Object.seal([2]);
    direct.arrays.push([1], held);
    const draw = new BlockInputs();
    draw.arrays.push([3], [4]);
    let active = draw;
    const reader = new ReaderArray(direct, () => active, 1);

    reader.refresh();
    expect(draw.arrays[1]).toBe(held);
    expect(held).toEqual([4]);
    held[0] = 5;
    active = direct;
    reader.refresh();
    expect(direct.arrays[1]).toBe(held);
    expect(direct.arrays).toEqual([[1], [2]]);
    expect(draw.arrays).toEqual([[3], [5]]);
  });

  it('preserves deleted indices in both directions when lengths differ', () => {
    const direct = new BlockInputs();
    const held = [1, 2];
    delete held[0];
    direct.arrays.push(held);
    const draw = new BlockInputs();
    draw.arrays.push([3, 4, 5]);
    delete draw.arrays[0]![1];
    let active = draw;
    const reader = new ReaderArray(direct, () => active, 0);

    reader.refresh();
    expect(held).toHaveLength(3);
    expect(1 in held).toBe(false);
    expect(held[2]).toBe(5);
    expect(direct.arrays[0]).toHaveLength(2);
    expect(0 in direct.arrays[0]!).toBe(false);
    active = direct;
    reader.refresh();
    expect(held).toHaveLength(2);
    expect(0 in held).toBe(false);
    expect(held[1]).toBe(2);
  });

  it('avoids a write to a frozen array when the active inputs stay the same', () => {
    const direct = new BlockInputs();
    direct.arrays.push([1]);
    const held = Object.freeze(direct.arrays[0]!);
    const reader = new ReaderArray(direct, () => direct, 0);
    reader.refresh();
    expect(direct.arrays[0]).toBe(held);
  });
});
