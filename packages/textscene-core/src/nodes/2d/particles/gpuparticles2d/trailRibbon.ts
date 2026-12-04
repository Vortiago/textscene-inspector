import * as THREE from 'three';
import {
  VERTEX_STAGE_BONES_ATTRIBUTE,
  VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
} from '../../../../shaders/spatial/meshAttributes';
import { flipbookCell, type ParticlesFlipbook } from '../../../../r3f/particlesFlipbook';
import { PARTICLE_CUSTOM_OFFSET, PARTICLE_FLOATS } from '../../../shared/particles3d/particleBuffer';
import { skinTrailGeometry } from '../../../shared/particles3d/skinTrails';

/** The z of `INSTANCE_CUSTOM`, which picks the flipbook cell. */
const CUSTOM_DATA_Z = 2;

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
    const bone = Math.trunc(row / subdivisions);
    const blend = 1 - (row % subdivisions) / subdivisions;
    positions.push(-width / 2, 0, 0, width / 2, 0, 0);
    uvs.push(0, 1 - v, 1, 1 - v);
    for (let side = 0; side < 2; side++) {
      bones.push(bone, Math.min(sections, bone + 1), 0, 0);
      weights.push(blend, 1 - blend, 0, 0);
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
  for (let vertex = 0; vertex < positions.count; vertex++) {
    const head = Math.trunc(vertex / vertexCount) * sections * PARTICLE_FLOATS;
    const cell = flipbookCell(flipbook, copies[head + PARTICLE_CUSTOM_OFFSET + CUSTOM_DATA_Z]!);
    positions.setXY(vertex, positions.getX(vertex) / cell.hFrames, -positions.getY(vertex) / cell.vFrames);
    // three's V runs up and Godot's down: the cell is windowed in Godot's.
    uvs.setXY(
      vertex,
      uvs.getX(vertex) / cell.hFrames + cell.uOffset,
      1 - ((1 - uvs.getY(vertex)) / cell.vFrames + cell.vOffset)
    );
  }
  return trails;
}
