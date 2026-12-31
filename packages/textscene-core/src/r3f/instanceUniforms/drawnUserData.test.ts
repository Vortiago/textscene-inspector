import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parsedShader } from '../../shaders/language/parseShader';
import { instanceUniformsLocationOf } from '../../shaders/uniforms/instanceSlots';
import { nodeInstanceUniformsOf } from '../../shaders/uniforms/nodeInstanceUniforms';
import { NodeInstanceValues } from '../../shaders/uniforms/nodeInstanceValues';
import { drawnUserData } from './drawnUserData';

const SPEED = parsedShader('shader_type spatial;\ninstance uniform float speed;\n').tree.uniforms;

const objectWith = (userData: object) => Object.assign(new THREE.Object3D(), { userData });

describe('drawnUserData', () => {
  it("holds the node's instance uniform slots", () => {
    const node = new NodeInstanceValues({ bufferSize: 4096, globals: [], linearisesInstanceColours: true });
    nodeInstanceUniformsOf(node, {} as WebGL2RenderingContext).addMaterial(SPEED);

    expect(instanceUniformsLocationOf(objectWith(drawnUserData(1, node)))).toBe(node.location);
    node.free();
  });

  it('holds no slots for a draw under no node (edge case)', () => {
    expect(instanceUniformsLocationOf(objectWith(drawnUserData(1, null)))).toBe(-1);
  });
});
