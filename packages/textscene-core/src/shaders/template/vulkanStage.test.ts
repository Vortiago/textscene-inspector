import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cameraRowsAreGodots, vulkanPointCoord } from './vulkanStage.js';
import { drawShadowCaster } from '../pipeline/shadowCasters.js';

interface JoinedNode {
  readonly nodeType: string;
  readonly nodes: readonly { readonly op?: string }[];
}

describe('vulkanPointCoord', () => {
  it("is a vec2 of three's point UV with its y turned, so it starts at the top row", () => {
    const coord = vulkanPointCoord() as unknown as JoinedNode;

    expect([coord.nodeType, coord.nodes.length, coord.nodes[1]!.op]).toEqual(['vec2', 2, '-']);
  });

  it('builds a node of its own on each call', () => {
    expect(vulkanPointCoord()).not.toBe(vulkanPointCoord());
  });
});

describe('cameraRowsAreGodots', () => {
  const update = cameraRowsAreGodots as unknown as {
    update(frame: { camera: THREE.Camera }): void;
    value: number;
  };

  /** A camera whose clip y is turned, as a render in Godot's rows turns it. */
  function godotRowsCamera(): THREE.Camera {
    const camera = new THREE.PerspectiveCamera();
    camera.projectionMatrix.elements[5] = -camera.projectionMatrix.elements[5]!;
    return camera;
  }

  it("is 1 for a draw through a camera in Godot's rows", () => {
    update.update({ camera: godotRowsCamera() });

    expect(update.value).toBe(1);
  });

  it("reads the light's camera in a caster draw, not the outer render's camera in Godot's rows", () => {
    let value: number | null = null;
    const renderer = {
      state: { viewport: () => {} },
      getContext: () => ({ VIEWPORT: 0x0ba2, getParameter: () => Int32Array.from([0, 0, 64, 64]) }),
      getRenderTarget: () => null,
      renderBufferDirect: () => {
        update.update({ camera: godotRowsCamera() });
        value = update.value;
      },
    } as unknown as THREE.WebGLRenderer;
    const geometry = new THREE.BufferGeometry();
    const caster = new THREE.MeshBasicMaterial();
    const light = new THREE.OrthographicCamera();
    drawShadowCaster(renderer, light, geometry, caster, new THREE.Mesh(geometry), null as never);

    expect(value).toBe(0);
  });
});
