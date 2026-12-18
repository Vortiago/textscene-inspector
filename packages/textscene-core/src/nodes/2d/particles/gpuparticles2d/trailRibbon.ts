import * as THREE from 'three';
import {
  VERTEX_STAGE_BONES_ATTRIBUTE,
  VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
} from '../../../../shaders/spatial/meshAttributes';
import {
  cellU,
  cellV,
  cellX,
  cellY,
  flipbookCell,
  type ParticlesFlipbook,
} from '../../../../r3f/particlesFlipbook';
import { PARTICLE_CUSTOM_OFFSET } from '../../../shared/particles3d/particleBuffer';
import { TrailSkin } from './skinTrails';
import { sectionBones } from '../../../../resources/meshes/primitivemesh/rows';
import { storedBoneWeight } from '../../../../godot/rendering/unorm16';
import { PARTICLE_INSTANCE_FLOATS } from '../../../../godot/scene/cpuParticles.js';
import { CANVAS_ITEM_MATERIAL_FLIPBOOK_CUSTOM_Z } from '../../../../godot/scene/canvasItemMaterial.js';

/** `gpu_particles_2d.cpp:616-674` with three's V up; every vertex is at y 0: the sections place rows. */
export function trailRibbon(width: number, sections: number, subdivisions: number): THREE.BufferGeometry {
  const segments = sections * subdivisions;
  const positions: number[] = [];
  const uvs: number[] = [];
  const bones: number[] = [];
  const weights: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= segments; row++) {
    const v = row / segments;
    const rowBones = sectionBones(row, sections, subdivisions);
    positions.push(-width / 2, 0, 0, width / 2, 0, 0);
    uvs.push(0, 1 - v, 1, 1 - v);
    for (let side = 0; side < 2; side++) {
      bones.push(...rowBones.indices);
      weights.push(...rowBones.weights.map(storedBoneWeight));
    }
    const base = row * 2 - 2;
    if (row > 0) indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const ribbon = new THREE.BufferGeometry();
  ribbon.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  ribbon.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  ribbon.setAttribute(VERTEX_STAGE_BONES_ATTRIBUTE, new THREE.Uint16BufferAttribute(bones, 4));
  ribbon.setAttribute(VERTEX_STAGE_WEIGHTS_ATTRIBUTE, new THREE.Float32BufferAttribute(weights, 4));
  ribbon.setIndex(indices);
  return ribbon;
}

/** Every particle's ribbon, skinned in place as `canvas.glsl:211-245`. The caller disposes the geometry. */
export class CanvasTrails {
  private readonly skin: TrailSkin;
  /** The ribbon's own UVs, which each write windows to a cell again. */
  private readonly ribbonUvs: THREE.BufferAttribute;

  constructor(
    ribbon: THREE.BufferGeometry,
    particles: number,
    private readonly sections: number,
    private readonly flipbook: ParticlesFlipbook | null
  ) {
    this.skin = new TrailSkin(ribbon, particles);
    this.ribbonUvs = ribbon.getAttribute('uv') as THREE.BufferAttribute;
  }

  get geometry(): THREE.BufferGeometry {
    return this.skin.geometry;
  }

  /**
   * Places each particle's ribbon through its section rows of `copies`.
   * @perFrame
   */
  write(copies: Float32Array): void {
    const { sections } = this;
    this.skin.write(copies, sections);
    const positions = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    const uvs = this.geometry.getAttribute('uv') as THREE.BufferAttribute;
    const ribbonUvs = this.ribbonUvs;
    const vertexCount = ribbonUvs.count;
    for (let particle = 0; particle * vertexCount < positions.count; particle++) {
      const head = particle * sections * PARTICLE_INSTANCE_FLOATS;
      const cell = flipbookCell(
        this.flipbook,
        copies[head + PARTICLE_CUSTOM_OFFSET + CANVAS_ITEM_MATERIAL_FLIPBOOK_CUSTOM_Z]!
      );
      for (let corner = 0; corner < vertexCount; corner++) {
        const vertex = particle * vertexCount + corner;
        positions.setXY(vertex, cellX(cell, positions.getX(vertex)), cellY(cell, -positions.getY(vertex)));
        uvs.setXY(vertex, cellU(cell, ribbonUvs.getX(corner)), cellV(cell, ribbonUvs.getY(corner)));
      }
    }
    uvs.needsUpdate = true;
  }
}
