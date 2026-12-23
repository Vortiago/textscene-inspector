import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { addImportLods } from './importLods';
import { surfaceLods } from '../../meshes/surfaceLods';
import { importedSurface } from './testing/importedSurface';
import { NO_SIDECAR } from './testing/noSidecar';
import measured from './importLods.godot.json';

const sphere = measured.cases.find((surface) => surface.name === 'sphere')!;

describe('addImportLods', () => {
  it("asks for each mesh's settings by its import id", async () => {
    const asked: string[] = [];
    await importedSurface(sphere, {
      ...NO_SIDECAR,
      lodGeneration: { normalMergeAngle: (meshId) => (asked.push(meshId), 20) },
    });

    expect(asked).toEqual(['_mesh']);
  });

  it('leaves a mesh the settings give no LODs without LODs', async () => {
    const mesh = await importedSurface(sphere, {
      ...NO_SIDECAR,
      lodGeneration: { normalMergeAngle: () => null },
    });

    expect(surfaceLods(mesh.geometry)).toBeUndefined();
    expect(mesh.geometry.drawRange.count).toBe(Infinity);
  });

  it('keeps the full surface in the draw range', async () => {
    const mesh = await importedSurface(sphere);

    expect(mesh.geometry.drawRange.count).toBe(sphere.indices!.length);
  });
});

describe('addImportLods on a loaded scene', () => {
  it('skips an indexed primitive without positions and continues to the next mesh', () => {
    const empty = new THREE.Mesh(new THREE.BufferGeometry().setIndex([0, 1, 2]));
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16));
    const scene = new THREE.Group().add(empty, sphere);
    addImportLods(scene, new Map(), [], { normalMergeAngle: () => 20 });
    expect(surfaceLods(empty.geometry)).toBeUndefined();
    expect(surfaceLods(sphere.geometry)?.[0]?.length).toBeGreaterThan(0);
  });

  it("gives each triangle mesh the LODs its import id's settings ask for", () => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16));
    const root = new THREE.Group().add(mesh);
    const associations = new Map([[mesh, { meshes: 0 }]]) as unknown as GLTFParser['associations'];
    const asked: string[] = [];

    addImportLods(root, associations, ['Ball'], { normalMergeAngle: (id) => (asked.push(id), 20) });

    expect(asked).toEqual(['Ball']);
    expect(surfaceLods(mesh.geometry)?.[0]?.length).toBeGreaterThan(0);
  });

  it('skips a mesh the settings give no LODs', () => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16));
    const associations = new Map([[mesh, { meshes: 0 }]]) as unknown as GLTFParser['associations'];

    addImportLods(new THREE.Group().add(mesh), associations, ['Ball'], { normalMergeAngle: () => null });

    expect(surfaceLods(mesh.geometry)).toBeUndefined();
  });
});

describe('addImportLods on a partial triangle', () => {
  it('leaves a mesh whose corners end in a partial triangle without LODs, and loads it', () => {
    const geometry = new THREE.SphereGeometry(1, 32, 16);
    geometry.setIndex(Array.from(geometry.index!.array).slice(0, -1));
    const mesh = new THREE.Mesh(geometry);
    const associations = new Map([[mesh, { meshes: 0 }]]) as unknown as GLTFParser['associations'];

    addImportLods(new THREE.Group().add(mesh), associations, ['Ball'], { normalMergeAngle: () => 20 });

    expect(surfaceLods(mesh.geometry)).toBeUndefined();
  });
});
