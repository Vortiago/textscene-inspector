import * as THREE from 'three';
import {
  emulatedPointGeometry,
  instancedPoints,
  type DrawRange,
} from '../../shaders/template/emulatedPoints.js';
import type { PointDraw } from '../../shaders/spatial/spatialPipeline.js';
import { NO_RAYCAST } from '../../shaders/pipeline/noRaycast.js';
import type { SkinDraw } from '../../shaders/pipeline/drawable.js';
import { HIDDEN_SURFACE } from '../materials/useOneSurfaceStartingMaterial.js';
import { SURFACE_DRAW_STATE, followSurfaceDrawState } from '../surfaceDrawState.js';
import { observeSceneCamera } from '../sceneRenderCamera.js';
import { surfaceWriteOf, withGodotSurface } from './godotSurfaceWrite.js';
import { drawsInstances, setGeometryBoxBound } from '../bounds.js';
import { blendAtParentWeights } from '../../shaders/spatial/blendShapeWords.js';

type SurfaceHost = THREE.Object3D & { geometry: THREE.BufferGeometry };

/** The draw group of each emulated draw, whose quads are rebuilt from its parent's surface on a change. */
// eslint-disable-next-line no-restricted-syntax -- written by `emulated`, cleared when the draw is collected
const emulatedGroups = new WeakMap<THREE.Object3D, number | null>();

/** The points are the host's own draw, so they take its order, shadow receipt and camera layers too. */
const POINTS_DRAW_STATE = [...SURFACE_DRAW_STATE, 'receiveShadow', 'renderOrder', 'layers'] as const;

/** A child draws the points while placed (`scene_shader_forward_clustered.cpp:417`). Null: the host does. */
export function drawPoints(
  host: SurfaceHost,
  drawGroup: number | null,
  material: THREE.Material,
  pointDraw: PointDraw,
  scene: THREE.Scene,
  isPlaced: () => boolean
): (() => void) | null {
  if (pointDraw === 'native' && (host as THREE.Points).isPoints) return null;
  const drawn =
    pointDraw === 'native' ? nativePoints(host, drawGroup, material) : emulated(host, drawGroup, material);
  drawn.raycast = NO_RAYCAST;
  (drawn as SkinDraw).godotSkinHost = host;
  followSurfaceDrawState(drawn, host, POINTS_DRAW_STATE);
  Object.defineProperty(drawn, 'visible', { get: isPlaced, set: () => {} });
  host.add(drawn);
  const stopRefresh =
    drawn instanceof THREE.Mesh ? observeSceneCamera(scene, () => refreshEmulatedPoints(drawn, host)) : null;
  return () => {
    stopRefresh?.();
    host.remove(drawn);
    if (pointDraw === 'emulated') drawn.geometry.dispose();
  };
}

/** Points of the host's surface as it is at each draw, so a new mesh on the host draws at once. */
function nativePoints(host: SurfaceHost, drawGroup: number | null, material: THREE.Material): THREE.Points {
  const drawn = new THREE.Points(
    host.geometry,
    drawGroup === null ? material : groupMaterials(drawGroup, material)
  );
  Object.defineProperty(drawn, 'geometry', { get: () => host.geometry });
  blendAtParentWeights(drawn);
  cullAtHostInstances(drawn, host);
  return drawn;
}

/** Each group's material: `material` at `drawGroup`, the others drawing nothing. */
function groupMaterials(drawGroup: number, material: THREE.Material): THREE.Material[] {
  return Array.from({ length: drawGroup + 1 }, (_, group) =>
    group === drawGroup ? material : HIDDEN_SURFACE
  );
}

function emulated(host: SurfaceHost, drawGroup: number | null, material: THREE.Material): THREE.Mesh {
  const drawn = new THREE.Mesh(pointQuads(host, drawGroup), material);
  emulatedGroups.set(drawn, drawGroup);
  builtFrom.set(drawn, buildOf(host));
  followHostBounds(drawn, host);
  cullAtHostInstances(drawn, host);
  return drawn;
}

/** three culls by an object's own sphere before its geometry's (r187 `Frustum.intersectsObject`). */
function cullAtHostInstances(drawn: THREE.Object3D, host: SurfaceHost): void {
  const instanced = host as Partial<THREE.InstancedMesh>;
  Object.defineProperty(drawn, 'boundingSphere', { get: () => instanced.boundingSphere ?? undefined });
}

/** The surface write and instance count each emulated draw's quads come from. */
interface QuadsBuild {
  readonly write: unknown;
  readonly instances: number;
}

/** Written by `emulated` and the refresh. */
// eslint-disable-next-line no-restricted-syntax -- a record of the last build, compared before each render
const builtFrom = new WeakMap<THREE.Object3D, QuadsBuild>();

const buildOf = (host: SurfaceHost): QuadsBuild => ({
  write: surfaceWriteOf(host.geometry),
  instances: hostInstanceCount(host),
});

/** A MultiMesh host repeats every point once per instance, instance by instance. */
function pointQuads(host: SurfaceHost, drawGroup: number | null): THREE.InstancedBufferGeometry {
  const points = emulatedPointGeometry(host.geometry, groupRange(host.geometry, drawGroup));
  return instancedPoints(points, hostInstanceCount(host));
}

function hostInstanceCount(host: SurfaceHost): number {
  const instanced = host as Partial<THREE.InstancedMesh>;
  if (instanced.isInstancedMesh) return instanced.count ?? 1;
  return (host.geometry as Partial<THREE.InstancedBufferGeometry>).instanceCount ?? 1;
}

/** Rebuilds `drawn`'s quads on a new write of its host's surface, before the render list culls them. */
function refreshEmulatedPoints(drawn: THREE.Mesh, host: SurfaceHost): void {
  const surface = host.geometry;
  if (surface.getAttribute('position')) withGodotSurface(surface);
  const build = buildOf(host);
  const built = builtFrom.get(drawn);
  if (built?.write === build.write && built?.instances === build.instances) return;
  builtFrom.set(drawn, build);
  const drawing = drawn.geometry;
  drawn.geometry = pointQuads(host, emulatedGroups.get(drawn) ?? null);
  // Disposed after the render: a render of another camera, started before this one, may hold it in its list.
  queueMicrotask(() => drawing.dispose());
  followHostBounds(drawn, host);
}

/** The quads share the surface's box. Under an instanced host one surface is not the draw. */
function followHostBounds(drawn: THREE.Mesh, host: SurfaceHost): void {
  setGeometryBoxBound(drawn, !drawsInstances(host));
}

/**
 * Whether `drawn` draws emulated points, whose geometry is quads and no surface of its own.
 * @perFrame
 */
export const isEmulatedPoints = (drawn: THREE.Object3D): boolean => emulatedGroups.has(drawn);

/** The corners of `surface` that `group` draws, or the whole surface for no group. */
function groupRange(surface: THREE.BufferGeometry, group: number | null): DrawRange | undefined {
  if (group === null) return undefined;
  const range = surface.groups[group];
  if (!range)
    throw new Error(`expected a draw group ${group} on the surface, found ${surface.groups.length}`);
  return range;
}
