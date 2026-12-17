import * as THREE from 'three';
import type { LastOpaqueStep } from '../../godot/rendering/forwardClustered.js';
import { NO_RAYCAST } from './noRaycast.js';
import { ENGINE_DRAW_FLAG } from './engineDraw.js';

// A gizmo Group takes the top group order too, so the mesh's own order breaks the tie.
const FIRST_OPAQUE_RENDER_ORDER = Number.MIN_SAFE_INTEGER;
const LAST_OPAQUE_RENDER_ORDER = Number.MAX_SAFE_INTEGER;

/**
 * Whether `renderOrder` is a sentinel's, which no other rule of the opaque order may pass.
 * @perFrame
 */
export const isOpaqueSentinelOrder = (renderOrder: number): boolean =>
  renderOrder === FIRST_OPAQUE_RENDER_ORDER || renderOrder === LAST_OPAQUE_RENDER_ORDER;

type Reach = (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => void;

/** A sentinel mesh's user data: the step a last sentinel runs at, zero for a first sentinel. */
interface SentinelData {
  readonly tscnFrameExcluded: true;
  readonly [ENGINE_DRAW_FLAG]: true;
  readonly step: number;
}

/**
 * The order of two sentinels at one end of the list, by their steps.
 * @perFrame
 */
export const sentinelStepOrder = (a: THREE.Object3D, b: THREE.Object3D): number => stepOf(a) - stepOf(b);

const stepOf = (object: THREE.Object3D): number => (object.userData as Partial<SentinelData>).step ?? 0;

// three takes a Group's order only in the camera's layers (r187 `WebGLRenderer.js:1877-1883`).
class OpaqueSentinel extends THREE.Group {
  readonly mesh = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false })
  );

  constructor(name: string, renderOrder: number, reach: Reach, step = 0) {
    super();
    this.name = name;
    this.renderOrder = renderOrder;
    this.layers.enableAll();
    this.matrixAutoUpdate = false;
    const { mesh } = this;
    mesh.renderOrder = renderOrder;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.layers.enableAll();
    mesh.userData = { tscnFrameExcluded: true, [ENGINE_DRAW_FLAG]: true, step } satisfies SentinelData;
    mesh.raycast = NO_RAYCAST;
    mesh.onBeforeRender = reach;
    this.add(mesh);
  }

  /** Frees the mesh's geometry and material. */
  override dispose(): void {
    super.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

export type { OpaqueSentinel };

/**
 * A sentinel named `name` that three reaches first in the opaque list.
 *
 * @canonical A sentinel three draws first in the opaque list
 * @perFrame
 */
export function createFirstOpaqueSentinel(name: string, reach: Reach): OpaqueSentinel {
  return new OpaqueSentinel(name, FIRST_OPAQUE_RENDER_ORDER, reach);
}

/**
 * A sentinel named `name` that three reaches last in the opaque list, before the alpha pass.
 *
 * @canonical A sentinel three draws last in the opaque list
 * @perFrame
 */
export function createLastOpaqueSentinel(name: string, step: LastOpaqueStep, reach: Reach): OpaqueSentinel {
  return new OpaqueSentinel(name, LAST_OPAQUE_RENDER_ORDER, reach, step);
}
