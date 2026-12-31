import type * as THREE from 'three';
import { drawnMaterialOf, drawsDebugLines } from './debugSurfaces.js';
import { scopeToDraw, type DrawScope } from './drawScope.js';
import { setNodeObject } from './nodeObject.js';

/** The part of `WEBGL_polygon_mode` a draw calls. */
interface PolygonModeExtension {
  readonly LINE_WEBGL: number;
  readonly FILL_WEBGL: number;
  polygonModeWEBGL(face: number, mode: number): void;
}

/** Written only by `drawAsLines` and `copyPolygonMode`. An entry goes with its material. */
const lineMaterials = new WeakSet<THREE.Material>();

/** Draws `material`'s triangles as their edges after the cull, as `VK_POLYGON_MODE_LINE` does. */
export function drawAsLines(material: THREE.Material): void {
  lineMaterials.add(material);
}

/** Draws `to` in the polygon mode of `from`. */
export function copyPolygonMode(from: THREE.Material, to: THREE.Material): void {
  if (lineMaterials.has(from)) lineMaterials.add(to);
}

/** Written only by `installGodotPolygonMode`. An entry goes with its renderer. */
const installedRenderers = new WeakSet<THREE.WebGLRenderer>();

type BufferDraw = THREE.WebGLRenderer['renderBufferDirect'];

/** A renderer's own draw and the extension it asks for, which the installed draw reads. */
interface PolygonModeDraw {
  readonly renderer: THREE.WebGLRenderer;
  readonly draw: BufferDraw;
  readonly extension: () => PolygonModeExtension | null;
  /** The mode of the draw in progress. Written only by `setLineMode` and `setFillMode`. */
  isLineMode: boolean;
}

/** The draw in progress, for `drawPending`. Written only by `drawInPolygonMode`, which empties it. */
const pending = {
  draw: null as BufferDraw | null,
  camera: null as THREE.Camera | null,
  scene: null as THREE.Scene | null,
  geometry: null as THREE.BufferGeometry | null,
  drawnMaterial: null as THREE.Material | null,
  object: null as THREE.Object3D | null,
  group: null as THREE.GeometryGroup | null,
};

/**
 * Sets the polygon mode around each draw of a line material, and draws a debug mode's replacements.
 * @notPerFrame a renderer installs its polygon mode once
 */
export function installGodotPolygonMode(renderer: THREE.WebGLRenderer): void {
  if (installedRenderers.has(renderer)) return;
  installedRenderers.add(renderer);
  const state: PolygonModeDraw = {
    renderer,
    draw: renderer.renderBufferDirect.bind(renderer),
    extension: polygonModeExtension(renderer),
    isLineMode: false,
  };
  renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
    const drawn = drawnMaterialOf(material);
    if (drawn !== material) runMaterialHooks(renderer, camera, scene, geometry, drawn, object, group);
    drawInPolygonMode(state, camera, scene, geometry, drawn, object, group);
  };
  scopeToDraw(renderer, fillsInside(state));
}

/**
 * What three runs for the material of a draw (r187 `WebGLRenderer.js:2168-2182`), for its replacement.
 * @perFrame
 */
function runMaterialHooks(
  renderer: THREE.WebGLRenderer,
  camera: THREE.Camera,
  scene: THREE.Scene,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  object: THREE.Object3D,
  group: THREE.GeometryGroup
): void {
  setNodeObject(renderer, object, material);
  material.onBeforeRender(renderer, scene, camera, geometry, object, group as unknown as THREE.Group);
}

/**
 * A render inside a line draw fills its own surfaces.
 * @notPerFrame a renderer makes its scope once
 */
function fillsInside(state: PolygonModeDraw): DrawScope {
  const outerModes: boolean[] = [];
  return {
    leaveDraw() {
      outerModes.push(state.isLineMode);
      if (state.isLineMode) setFillMode(state);
    },
    returnToDraw() {
      if (outerModes.pop()) setLineMode(state);
    },
  };
}

/**
 * Draws a triangle mesh of a line material as lines, and any other draw as three does.
 * @perFrame
 */
function drawInPolygonMode(
  state: PolygonModeDraw,
  camera: THREE.Camera,
  scene: THREE.Scene,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  object: THREE.Object3D,
  group: THREE.GeometryGroup
): void {
  if (!drawsTriangleLines(material, object)) {
    state.draw(camera, scene, geometry, material, object, group);
    return;
  }
  pending.draw = state.draw;
  pending.camera = camera;
  pending.scene = scene;
  pending.geometry = geometry;
  pending.drawnMaterial = material;
  pending.object = object;
  pending.group = group;
  try {
    if (state.extension()) drawInLineMode(state, drawPending);
    else drawAsGlLines(material, drawPending);
  } finally {
    emptyPending();
  }
}

/** @perFrame */
function emptyPending(): void {
  pending.draw = null;
  pending.camera = null;
  pending.scene = null;
  pending.geometry = null;
  pending.drawnMaterial = null;
  pending.object = null;
  pending.group = null;
}

/** @perFrame */
function drawPending(): void {
  const { draw, camera, scene, geometry, drawnMaterial, object, group } = pending;
  draw!(camera!, scene!, geometry!, drawnMaterial!, object!, group!);
}

/** The polygon mode leaves a points or lines primitive as it is. */
const drawsTriangleLines = (material: THREE.Material, object: THREE.Object3D): boolean =>
  (lineMaterials.has(material) || drawsDebugLines(material)) && (object as THREE.Mesh).isMesh === true;

/** The extension of `renderer`'s context, asked for again after a restore, which drops the old object. */
function polygonModeExtension(renderer: THREE.WebGLRenderer): () => PolygonModeExtension | null {
  // Asked for at the first line draw: WebKit logs a warning for each context that turns the extension on.
  let extension: PolygonModeExtension | null | undefined;
  return () => {
    if (extension === undefined) {
      extension = renderer.getContext().getExtension('WEBGL_polygon_mode') as PolygonModeExtension | null;
      renderer.domElement.addEventListener('webglcontextrestored', () => (extension = undefined), {
        once: true,
      });
    }
    return extension;
  };
}

/** @perFrame */
function drawInLineMode(state: PolygonModeDraw, draw: () => void): void {
  setLineMode(state);
  try {
    draw();
  } finally {
    setFillMode(state);
  }
}

/** @perFrame */
function setLineMode(state: PolygonModeDraw): void {
  const polygonMode = state.extension()!;
  polygonMode.polygonModeWEBGL(state.renderer.getContext().FRONT_AND_BACK, polygonMode.LINE_WEBGL);
  state.isLineMode = true;
}

/** @perFrame */
function setFillMode(state: PolygonModeDraw): void {
  const polygonMode = state.extension()!;
  polygonMode.polygonModeWEBGL(state.renderer.getContext().FRONT_AND_BACK, polygonMode.FILL_WEBGL);
  state.isLineMode = false;
}

/**
 * Firefox has no polygon mode. three reads any material's `wireframe` (`WebGLRenderer.js:1215`).
 * @perFrame
 */
function drawAsGlLines(material: THREE.Material, draw: () => void): void {
  const withWireframe = material as THREE.Material & { wireframe?: boolean };
  const wasWireframe = withWireframe.wireframe;
  withWireframe.wireframe = true;
  try {
    draw();
  } finally {
    withWireframe.wireframe = wasWireframe;
  }
}
