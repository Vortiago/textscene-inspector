import type * as THREE from 'three';
import type { LiveRows } from '../../../shared/particles3d/liveRows';

/** The mesh every particle draws. */
export interface ParticleMesh {
  readonly geometry: THREE.BufferGeometry;
  /** 1 for a quad, one a bind pose for a trail ribbon. */
  readonly trailSize: number;
}

/** The rows a settle copies into, and the rows each particle owns in them. */
export interface ParticleCopies {
  /** The copied rows in draw order, a trail's sections together, which each new pose writes again. */
  readonly rows: LiveRows;
  /** 1 without a trail, else the trail's bind poses. */
  readonly trailSize: number;
}

/** What a GPUParticles2D draws: its copied rows over its mesh. */
export interface DrawnParticles {
  readonly rows: LiveRows;
  readonly mesh: ParticleMesh;
}

/** A trail draws through one more bind pose than it has sections (`gpu_particles_2d.cpp:676`). */
export function trailBindPoses(sections: number): number {
  return sections + 1;
}
