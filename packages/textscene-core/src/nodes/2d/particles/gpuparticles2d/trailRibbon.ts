import * as THREE from 'three';
import {
  VERTEX_STAGE_BONES_ATTRIBUTE,
  VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
} from '../../../../shaders/spatial/meshAttributes';
import {
  cellPosition,
  cellUv,
  flipbookCell,
  type ParticlesFlipbook,
} from '../../../../r3f/particlesFlipbook';
import { PARTICLE_CUSTOM_OFFSET } from '../../../shared/particles3d/particleBuffer';
import { skinTrailGeometry } from '../../../shared/particles3d/skinTrails';
import { sectionBones } from '../../../../resources/meshes/primitivemesh/rows';
import { storedBoneWeight } from '../../../../godot/rendering/unorm16';
import { CPU_PARTICLES_3D_FLOATS_PER_PARTICLE } from '../../../../godot/scene/cpuParticles.js';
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

/** Skinned as `canvas.glsl:211-245`, in the head's flipbook cell, y up; the caller disposes the result. */
export function canvasTrailsGeometry(
  ribbon: THREE.BufferGeometry,
  copies: Float32Array,
  sections: number,
  flipbook: ParticlesFlipbook | null
): THREE.BufferGeometry {
  const trails = skinTrailGeometry(ribbon, copies, sections);
  const positions = trails.getAttribute('position');
  const uvs = trails.getAttribute('uv');
  const vertexCount = ribbon.getAttribute('position').count;
  for (let particle = 0; particle * vertexCount < positions.count; particle++) {
    const head = particle * sections * CPU_PARTICLES_3D_FLOATS_PER_PARTICLE;
    const cell = flipbookCell(
      flipbook,
      copies[head + PARTICLE_CUSTOM_OFFSET + CANVAS_ITEM_MATERIAL_FLIPBOOK_CUSTOM_Z]!
    );
    for (let vertex = particle * vertexCount; vertex < (particle + 1) * vertexCount; vertex++) {
      positions.setXY(vertex, ...cellPosition(cell, positions.getX(vertex), -positions.getY(vertex)));
      uvs.setXY(vertex, ...cellUv(cell, uvs.getX(vertex), uvs.getY(vertex)));
    }
  }
  return trails;
}
