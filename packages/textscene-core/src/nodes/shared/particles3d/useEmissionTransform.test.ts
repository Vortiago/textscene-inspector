import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { renderHook } from '@testing-library/react';
import type { TscnNode } from '../../../parser/types';
import { SpaceAnchoredObject } from '../../../r3f/SpaceAnchoredObject';
import { useEmissionTransform } from './useEmissionTransform';

/** A new parse of the emitter's node, as each live edit makes. */
const parsed = (): TscnNode => ({
  name: 'Rain',
  type: 'CPUParticles3D',
  properties: {},
  rawProperties: {},
  children: [],
});

function at(x: number, y: number, parent?: THREE.Object3D): THREE.Object3D {
  const object = new THREE.Object3D();
  object.position.set(x, y, 0);
  parent?.add(object);
  return object;
}

const renderEmission = (emitter: THREE.Object3D | null) =>
  renderHook(({ node }) => useEmissionTransform({ current: emitter }, node), {
    initialProps: { node: parsed() },
  });

describe('useEmissionTransform', () => {
  it('reads the emitter through its ancestors', () => {
    const { result } = renderEmission(at(0, 3, at(10, 0)));
    expect(result.current?.origin).toEqual({ x: 10, y: 3, z: 0 });
  });

  it('gives nothing without a mounted emitter (error case)', () => {
    expect(renderEmission(null).result.current).toBeNull();
  });

  it('leaves out the parent of a top_level ancestor after an edit too (edge case)', () => {
    const anchor = new SpaceAnchoredObject(null);
    at(10, 0).add(anchor);
    const { result, rerender } = renderEmission(at(0, 0, at(0, 3, anchor)));
    rerender({ node: parsed() });
    expect(result.current?.origin).toEqual({ x: 0, y: 3, z: 0 });
  });
});
