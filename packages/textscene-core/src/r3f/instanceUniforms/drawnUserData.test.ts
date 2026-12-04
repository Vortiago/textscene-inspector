import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { instanceUniformsOf } from '../../shaders/uniforms/instanceSlots';
import { NodeInstanceValues } from '../../shaders/uniforms/nodeInstanceValues';
import { drawnUserData } from './drawnUserData';

const objectWith = (userData: object) => Object.assign(new THREE.Object3D(), { userData });

describe('drawnUserData', () => {
  it("holds the node's instance uniform slots", () => {
    const node = new NodeInstanceValues(4096);

    expect(instanceUniformsOf(objectWith(drawnUserData(1, node)))).toBe(node);
  });

  it('holds no slots for a draw under no node (edge case)', () => {
    expect(instanceUniformsOf(objectWith(drawnUserData(1, null)))).toBeNull();
  });
});
