import * as THREE from 'three';
import { array, mix, uint, uniform, vec4, vertexIndex } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { QUAD_VERTICES } from '../../../godot/rendering/emulatedPoints.js';
import type { Vec4 } from '../../tslTypes.js';
import type { BoundNodeMaterial } from '../../uniforms/boundMaterial.js';
import { QUAD_CORNER } from '../devicePoints.js';
import type { ComputeDraw } from './emitComputePass.js';

export const MAX_COPY_REGIONS = 16;

interface Size {
  readonly width: number;
  readonly height: number;
}

/** The vertex index selects a corner, so the full triangle still needs no vertex buffer on replay. */
export class TexelQuads {
  readonly bounds = Array.from({ length: MAX_COPY_REGIONS }, () => new THREE.Vector4());
  private readonly tiles = new THREE.BufferGeometry();
  private readonly triangle: THREE.BufferGeometry;

  constructor(mesh: ComputeDraw['mesh']) {
    this.triangle = mesh.geometry;
    this.tiles.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    // Replay can bind vector uniforms. A buffer of uniforms would require a draw through three.
    const bounds = array(this.bounds.map((value) => uniform(value)));
    const box = (bounds.element(vertexIndex.div(uint(QUAD_VERTICES))) as unknown as Vec4).toVar();
    const material = mesh.material as unknown as BoundNodeMaterial;
    material.vertexNode = vec4(mix(box.xy, box.zw, QUAD_CORNER), 0, 1) as unknown as Node;
  }

  /** @perFrame */
  cover({ width, height }: Size, regions?: readonly THREE.Box2[] | null): THREE.BufferGeometry {
    if (!regions || regions.length > MAX_COPY_REGIONS) {
      // The first three corners are top left, bottom left and top right.
      this.bounds[0]!.set(-1, -3, 3, 1);
      return this.triangle;
    }
    this.tiles.setDrawRange(0, regions.length * QUAD_VERTICES);
    for (let i = 0; i < regions.length; i++) {
      const { min, max } = regions[i]!;
      this.bounds[i]!.set(
        (min.x / width) * 2 - 1,
        (min.y / height) * 2 - 1,
        (max.x / width) * 2 - 1,
        (max.y / height) * 2 - 1
      );
    }
    return this.tiles;
  }
}
