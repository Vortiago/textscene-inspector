import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { writeStoredLanes } from './storedLanes';

describe('writeStoredLanes', () => {
  it('writes the lanes of each listed vertex in turn', () => {
    const attribute = new THREE.BufferAttribute(new Float32Array([1, 2, 3, 4, 5, 6]), 2);
    const into = new Float32Array(4);

    writeStoredLanes(attribute, [2, 0], into);

    expect(Array.from(into)).toEqual([5, 6, 1, 2]);
  });

  it('reads an interleaved attribute at its offset and stride', () => {
    const data = new THREE.InterleavedBuffer(new Float32Array([0, 1, 9, 0, 2, 9]), 3);
    const into = new Float32Array(2);

    writeStoredLanes(new THREE.InterleavedBufferAttribute(data, 1, 1), [1, 0], into);

    expect(Array.from(into)).toEqual([2, 1]);
  });

  it('keeps the stored integer of a normalised attribute', () => {
    const attribute = new THREE.BufferAttribute(new Uint8Array([255, 128]), 1, true);
    const into = new Uint8Array(2);

    writeStoredLanes(attribute, [1, 0], into);

    expect(Array.from(into)).toEqual([128, 255]);
  });
});
