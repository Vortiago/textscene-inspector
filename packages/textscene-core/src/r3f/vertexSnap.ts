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

const UNIFORMS_GLSL = `uniform mat3 uWorldToGrid;
uniform vec2 uGridScale;
uniform vec2 uGridSize;
void main() {`;

// Not from `mvPosition`: the origin of the view is far off, and a near tie would round away there.
const SNAP_GLSL = `vec4 canvasVertex = modelMatrix * vec4( transformed, 1.0 );
vec2 gridVertex = ( uWorldToGrid * vec3( canvasVertex.xy, 1.0 ) ).xy;
vec2 snappedVertex = floor( gridVertex + 0.5 );
mvPosition.xy += ( snappedVertex - gridVertex ) / uGridScale;
gl_Position.xy = snappedVertex / uGridSize * 2.0 - 1.0;`;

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
          { three: 'void main() {', godot: UNIFORMS_GLSL },
          afterInclude('#include <project_vertex>', SNAP_GLSL),
        ],
      },
      'vertex snap'
    );
  },
};

export const vertexSnapInjection = (snaps: boolean): ProgramInjection | undefined =>
  snaps ? VERTEX_SNAP : undefined;
