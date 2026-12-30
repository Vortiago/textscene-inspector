import * as THREE from 'three';

interface Size {
  readonly width: number;
  readonly height: number;
}

type Region = THREE.Box2 | (Size & { readonly x: number; readonly y: number });

const VERTICES_PER_TILE = 6;

/** Two triangles per rectangle in one draw. A pass placed by geometry reads the clip-space corners. */
export class TexelQuads extends THREE.BufferGeometry {
  private position?: THREE.BufferAttribute;

  /** @perFrame */
  cover({ width, height }: Size, regions: readonly Region[]): this {
    const vertices = regions.length * VERTICES_PER_TILE;
    const position = this.position && this.position.count >= vertices ? this.position : this.grow(vertices);
    this.setDrawRange(0, vertices);
    for (let i = 0; i < regions.length; i++) {
      const region = regions[i]!;
      const x = 'min' in region ? region.min.x : region.x;
      const y = 'min' in region ? region.min.y : region.y;
      const endX = 'max' in region ? region.max.x : x + region.width;
      const endY = 'max' in region ? region.max.y : y + region.height;
      const left = Math.fround((x / width) * 2 - 1);
      const bottom = Math.fround((y / height) * 2 - 1);
      const right = Math.fround((endX / width) * 2 - 1);
      const top = Math.fround((endY / height) * 2 - 1);
      const at = i * VERTICES_PER_TILE;
      if (
        position.getX(at) === left &&
        position.getY(at) === bottom &&
        position.getX(at + 2) === right &&
        position.getY(at + 2) === top
      )
        continue;
      position.setXY(at, left, bottom);
      position.setXY(at + 1, right, bottom);
      position.setXY(at + 2, right, top);
      position.setXY(at + 3, left, bottom);
      position.setXY(at + 4, right, top);
      position.setXY(at + 5, left, top);
      position.needsUpdate = true;
    }
    return this;
  }

  /** @notPerFrame only on the first draw or when more rectangles need space */
  private grow(vertices: number): THREE.BufferAttribute {
    if (this.position) this.dispose();
    this.position = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(
      THREE.DynamicDrawUsage
    );
    this.setAttribute('position', this.position);
    return this.position;
  }
}
