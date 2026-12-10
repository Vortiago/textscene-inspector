/**
 * The billboard of a StandardMaterial3D surface, in its programs. Godot writes it in the vertex
 * shader as a new `MODELVIEW_MATRIX` and `MODELVIEW_NORMAL_MATRIX` (`material.cpp:1260-1335`), so it
 * replaces the model basis for that surface alone and keeps the model origin. A plain draw turns
 * about its node and an instanced draw about each instance, as Godot's MODEL_MATRIX holds each.
 */

import * as THREE from 'three';
import { type ProgramInjection } from './materialProgramInputs';

/**
 * The main camera's world matrix, which ENABLED and FIXED_Y read as `MAIN_CAM_INV_VIEW_MATRIX`, the
 * main camera even on a shadow pass (`material.cpp:1263-1264`). One value for every program, as it
 * is one camera for every draw of a render. Written only by {@link aimBillboards}.
 */
const MAIN_CAMERA_WORLD: THREE.IUniform<THREE.Matrix4> = { value: new THREE.Matrix4() };

/**
 * The world matrix of the camera this pass draws through, which PARTICLES reads as
 * `INV_VIEW_MATRIX`, a uniform in Godot too. A uniform, not `inverse( viewMatrix )`: no matrix
 * inverse per vertex. Written only by {@link aimBillboards}.
 */
const PASS_CAMERA_WORLD: THREE.IUniform<THREE.Matrix4> = { value: new THREE.Matrix4() };

/**
 * Aims every ENABLED and FIXED_Y billboard at `mainCamera`, and every PARTICLES one at
 * `passCamera`, before a billboarding draw. Each render writes its own cameras, so a SubViewport's
 * draws aim at the SubViewport's.
 * @perFrame
 */
export function aimBillboards(mainCamera: THREE.Camera, passCamera: THREE.Camera): void {
  MAIN_CAMERA_WORLD.value.copy(mainCamera.matrixWorld);
  PASS_CAMERA_WORLD.value.copy(passCamera.matrixWorld);
}

/** What a billboarding surface's colour and depth programs compile with. */
export interface BillboardInjections {
  /** The pose and the normal turn. */
  colour: ProgramInjection;
  /** The pose alone: a depth program reads no normal. */
  depth: ProgramInjection;
}
