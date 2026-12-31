import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DirectionalLight } from '../directionalLights.js';
import { specialiseSpatial } from '../spatialBindings.js';
import { transpileSpatial, type TranspiledSpatial } from '../transpileSpatial.js';
import { drawRange, restoreDrawnRange } from '../../pipeline/drawnRange.js';
import { drawSurface, visibleSurfaces } from '../../pipeline/opaqueSurfaces.js';
import { drawWithDebugSurfaces, setDebugReplacements } from '../../pipeline/debugSurfaces.js';
import { followWithAddedPasses } from './addedPassDraw.js';

type DrawArgs = Parameters<THREE.WebGLRenderer['renderBufferDirect']>;

const MUL = 'shader_type spatial;\nrender_mode blend_mul;\nvoid fragment() {\n\tALBEDO = vec3(0.5);\n}\n';

const SHADOWED_SUN = {
  direction: new THREE.Vector3(0, 1, 0),
  energy: 1,
  color: new THREE.Color(1, 1, 1),
  shadow: { splitEnds: [10, 25, 25, 25] },
} as unknown as DirectionalLight;

/** A gl_compatibility MUL shader keyed for two shadowed suns, so it draws its later passes apart. */
function mulUnderTwoSuns(): TranspiledSpatial {
  const spatial = transpileSpatial(MUL, { renderingMethod: 'gl_compatibility' });
  specialiseSpatial(spatial, {
    drawsDirectionalSoftShadows: false,
    holdsReflectionProbes: false,
    directionalLights: [SHADOWED_SUN, SHADOWED_SUN],
  });
  return spatial;
}

/** The added pass materials `object` draws after a colour draw of each of `drawn`. */
function addedDrawsAfter(object: THREE.Object3D, drawn: readonly THREE.Material[]): THREE.Material[] {
  const added: THREE.Material[] = [];
  const renderer = {
    renderBufferDirect: (...args: unknown[]) => added.push(args[3] as THREE.Material),
  } as unknown as THREE.WebGLRenderer;
  const geometry = new THREE.BufferGeometry();
  for (const material of drawn) {
    object.onAfterRender(renderer, new THREE.Scene(), new THREE.Camera(), geometry, material, null as never);
  }
  return added;
}

describe('followWithAddedPasses', () => {
  it('draws the added pass of each surface material one mesh holds (rasterizer_scene_gles3.cpp:3183)', () => {
    const [first, second] = [mulUnderTwoSuns(), mulUnderTwoSuns()];
    const mesh = new THREE.Mesh();
    followWithAddedPasses(mesh, first);
    followWithAddedPasses(mesh, second);

    expect(addedDrawsAfter(mesh, [first.material, second.material])).toEqual([
      first.addedPassMaterial,
      second.addedPassMaterial,
    ]);
  });

  it('draws no added pass where a debug replacement with none drew the surface', () => {
    const surface = mulUnderTwoSuns();
    const replacement = new THREE.MeshBasicMaterial();
    setDebugReplacements(surface.material, () => ({ material: replacement, dispose: () => {} }));
    const mesh = new THREE.Mesh();
    followWithAddedPasses(mesh, surface);

    const draw = () => addedDrawsAfter(mesh, [surface.material]);
    expect(drawWithDebugSurfaces('lighting', draw, undefined)).toEqual([]);
  });

  it('draws the added pass of a recompiled shader on the same mesh', () => {
    const [old, recompiled] = [mulUnderTwoSuns(), mulUnderTwoSuns()];
    const mesh = new THREE.Mesh();
    followWithAddedPasses(mesh, old);
    followWithAddedPasses(mesh, recompiled);

    expect(addedDrawsAfter(mesh, [recompiled.material])).toEqual([recompiled.addedPassMaterial]);
  });

  it('draws the added pass in the range of the colour draw, which the own hook of the mesh ends', () => {
    const spatial = mulUnderTwoSuns();
    const mesh = new THREE.Mesh();
    mesh.onAfterRender = restoreDrawnRange;
    followWithAddedPasses(mesh, spatial);
    const drawnCounts: number[] = [];
    const renderer = {
      renderBufferDirect: (...[, , { drawRange: range }]: DrawArgs) => drawnCounts.push(range.count),
    } as unknown as THREE.WebGLRenderer;

    drawRange(mesh.geometry, null, { start: 3, count: 6 });
    const { geometry } = mesh;
    mesh.onAfterRender(renderer, new THREE.Scene(), new THREE.Camera(), geometry, spatial.material, null!);

    expect(drawnCounts).toEqual([6]);
    expect(geometry.drawRange.count).toBe(Infinity);
  });

  it("keeps the mesh's own hook, which runs last", () => {
    const spatial = mulUnderTwoSuns();
    const mesh = new THREE.Mesh();
    const calls: string[] = [];
    mesh.onAfterRender = () => calls.push('own hook');
    followWithAddedPasses(mesh, spatial);
    const renderer = { renderBufferDirect: () => calls.push('added draw') } as unknown as THREE.WebGLRenderer;
    const { geometry } = mesh;
    mesh.onAfterRender(renderer, new THREE.Scene(), new THREE.Camera(), geometry, spatial.material, null!);

    expect(calls).toEqual(['added draw', 'own hook']);
  });

  it('draws the added pass once around a hook of the app that calls the one it replaced, without `this`', () => {
    const spatial = mulUnderTwoSuns();
    const mesh = new THREE.Mesh();
    followWithAddedPasses(mesh, spatial);
    const replaced = mesh.onAfterRender as (...drawn: unknown[]) => void;
    mesh.onAfterRender = (...drawn: unknown[]) => replaced(...drawn);
    followWithAddedPasses(mesh, spatial);

    expect(addedDrawsAfter(mesh, [spatial.material])).toEqual([spatial.addedPassMaterial]);

    mesh.onAfterRender = replaced;
    followWithAddedPasses(mesh, spatial);
    expect(addedDrawsAfter(mesh, [spatial.material])).toEqual([spatial.addedPassMaterial]);
  });

  it('draws nothing after a prepass draw, which hands the hooks the material of the surface', () => {
    const spatial = mulUnderTwoSuns();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), spatial.material);
    const scene = new THREE.Scene().add(mesh);
    const camera = new THREE.PerspectiveCamera();
    followWithAddedPasses(mesh, spatial);
    const drawn: THREE.Material[] = [];
    const renderer = {
      renderBufferDirect: (...[, , , material]: DrawArgs) => drawn.push(material),
    } as unknown as THREE.WebGLRenderer;
    const [surface] = visibleSurfaces(scene, camera, () => true);
    const depthDraw = new THREE.MeshBasicMaterial();

    drawSurface(renderer, scene, camera, surface!, depthDraw);

    expect(drawn).toEqual([depthDraw]);
  });

  it('draws the mesh that holds a hook copied from another mesh, and once', () => {
    const spatial = mulUnderTwoSuns();
    const [mesh, copy] = [new THREE.Mesh(), new THREE.Mesh()];
    followWithAddedPasses(mesh, spatial);
    copy.onAfterRender = mesh.onAfterRender;
    followWithAddedPasses(copy, spatial);
    const drawn: THREE.Object3D[] = [];
    const renderer = {
      renderBufferDirect: (...[, , , , object]: DrawArgs) => drawn.push(object),
    } as unknown as THREE.WebGLRenderer;

    const { geometry } = copy;
    copy.onAfterRender(renderer, new THREE.Scene(), new THREE.Camera(), geometry, spatial.material, null!);

    expect(drawn).toHaveLength(1);
    expect(drawn[0]).toBe(copy);
  });

  it('draws nothing after a draw of another material, such as a depth draw (edge case)', () => {
    const spatial = mulUnderTwoSuns();
    const mesh = new THREE.Mesh();
    followWithAddedPasses(mesh, spatial);

    expect(addedDrawsAfter(mesh, [new THREE.MeshBasicMaterial()])).toEqual([]);
  });
});
