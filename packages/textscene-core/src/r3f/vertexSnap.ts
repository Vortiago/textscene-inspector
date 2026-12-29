import * as THREE from 'three';
import { mutableTransform2D } from '../godot/math/transform2d';
import { canvasDataTransformInto } from './canvasShader/canvasTransforms';
import type { ProgramInjection } from './materialProgramInputs';
import { afterInclude, editedProgram } from './programEdit/chunkPatch';
import { renderTargetSize } from './renderTargetSize';

/** Written only by `writeVertexGrid`: how the canvas frame that draws now maps the world to its pixels. */
const grid = {
  uWorldToGrid: { value: new THREE.Matrix3() },
  /** Pixels for one unit of view space. */
  uGridScale: { value: new THREE.Vector2() },
  uGridSize: { value: new THREE.Vector2() },
};

// Written by `writeVertexGrid`, and read back before it returns.
const target = { width: 0, height: 0 };
const fromCanvas = mutableTransform2D();

/**
 * Tells the materials that snap their vertices what `camera` maps to a pixel of the bound target.
 * @perFrame
 */
export function writeVertexGrid(gl: THREE.WebGLRenderer, camera: THREE.Camera): void {
  camera.updateMatrixWorld();
  const { x, y } = renderTargetSize(gl, grid.uGridSize.value);
  target.width = x;
  target.height = y;
  const p = camera.projectionMatrix.elements;
  grid.uGridScale.value.set((p[0]! * x) / 2, (p[5]! * y) / 2);
  const t = canvasDataTransformInto(fromCanvas, camera, null, target);
  // The world's y goes up, and the canvas's down.
  grid.uWorldToGrid.value.set(t.a, 0 - t.c, t.tx, t.b, 0 - t.d, t.ty, 0, 0, 1);
}

/** The macro that tells another edit of the program that `snappedToGrid` is there. */
export const SNAPS_VERTICES_MACRO = 'SNAPS_VERTICES';

// Not from `mvPosition`: the origin of the view is far off, and a near tie would round away there.
const DECLARATIONS_GLSL = `#define ${SNAPS_VERTICES_MACRO}
uniform mat3 uWorldToGrid;
uniform vec2 uGridScale;
uniform vec2 uGridSize;
vec2 gridVertexOf( vec3 local ) {
	return ( uWorldToGrid * vec3( ( modelMatrix * vec4( local, 1.0 ) ).xy, 1.0 ) ).xy;
}
vec2 snappedToGrid( vec3 local ) {
	return floor( gridVertexOf( local ) + 0.5 ) / uGridSize * 2.0 - 1.0;
}
void main() {`;

const SNAP_GLSL = `vec2 gridVertex = gridVertexOf( transformed );
mvPosition.xy += ( floor( gridVertex + 0.5 ) - gridVertex ) / uGridScale;
gl_Position.xy = snappedToGrid( transformed );`;

/** What the canvas shader adds to a UV with a vertex snap, y down. */
export const SNAP_UV_NUDGE = 1e-5;

const NUDGE_UV_GLSL = `#ifdef USE_MAP
	vMapUv += vec2( ${SNAP_UV_NUDGE.toFixed(5)}, -${SNAP_UV_NUDGE.toFixed(5)} );
#endif`;

// canvas.glsl:281-292
/** `use_pixel_snap` of the canvas template, for a material of three's. */
const VERTEX_SNAP: ProgramInjection = {
  cacheKey: 'godot-vertex-snap',
  onBeforeCompile(shader) {
    Object.assign(shader.uniforms, grid);
    editedProgram(
      shader,
      {
        vertex: [
          { three: 'void main() {', godot: DECLARATIONS_GLSL },
          afterInclude('#include <uv_vertex>', NUDGE_UV_GLSL),
          afterInclude('#include <project_vertex>', SNAP_GLSL),
        ],
      },
      'vertex snap'
    );
  },
};

export const vertexSnapInjection = (snaps: boolean): ProgramInjection | undefined =>
  snaps ? VERTEX_SNAP : undefined;
