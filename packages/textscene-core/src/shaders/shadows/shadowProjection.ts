import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { ParaboloidCamera } from './positional/paraboloidCamera.js';

type ShadowCamera = THREE.PerspectiveCamera | THREE.OrthographicCamera | ParaboloidCamera;

// Five shared inputs, four lens inputs and six view-offset inputs in three r187.
const INPUTS = 5 + 4 + 6;

const projectionOf = perObject((_camera: ShadowCamera) => ({
  current: new Float64Array(INPUTS),
  previous: new Float64Array(INPUTS),
  count: 0,
  projection: new THREE.Matrix4(),
  inverse: new THREE.Matrix4(),
}));

/** @perFrame */
function readInputs(camera: ShadowCamera, values: Float64Array): number {
  let count = 0;
  values[count++] = camera.far;
  if (!('near' in camera)) return count;
  values[count++] = camera.near;
  values[count++] = camera.zoom;
  values[count++] = camera.coordinateSystem;
  values[count++] = Number(camera.reversedDepth);
  if ('fov' in camera) {
    values[count++] = camera.fov;
    values[count++] = camera.aspect;
    values[count++] = camera.filmGauge;
    values[count++] = camera.filmOffset;
  } else {
    values[count++] = camera.left;
    values[count++] = camera.right;
    values[count++] = camera.bottom;
    values[count++] = camera.top;
  }
  const { view } = camera;
  if (view?.enabled) {
    values[count++] = view.fullWidth;
    values[count++] = view.fullHeight;
    values[count++] = view.offsetX;
    values[count++] = view.offsetY;
    values[count++] = view.width;
    values[count++] = view.height;
  }
  return count;
}

/**
 * @canonical Update a shadow projection after a lens or projection matrix change
 * @perFrame
 */
export function updateShadowProjection(camera: ShadowCamera): void {
  const state = projectionOf(camera);
  const count = readInputs(camera, state.current);
  let unchanged = state.count === count;
  for (let i = 0; unchanged && i < count; i++) {
    unchanged = Object.is(state.current[i], state.previous[i]);
  }
  // Three can change the projection between fits, for example in SpotLightShadow.updateMatrices.
  if (
    unchanged &&
    state.projection.equals(camera.projectionMatrix) &&
    state.inverse.equals(camera.projectionMatrixInverse)
  )
    return;
  camera.updateProjectionMatrix();
  state.previous.set(state.current);
  state.count = count;
  state.projection.copy(camera.projectionMatrix);
  state.inverse.copy(camera.projectionMatrixInverse);
}
