import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Surface } from '../opaqueSurfaces';
import { PrepassRepeats } from './prepassRepeats';
import { repeatedDrawOf } from './repeatedDraw';
import { setRepeatInstance, setRepeatMaterial } from './repeatSources';

const GEOMETRY = new THREE.BoxGeometry();
const CAMERA = new THREE.PerspectiveCamera(70, 1, 0.05, 4000);
const RENDERER = { domElement: { width: 800 } } as unknown as THREE.WebGLRenderer;

function repeatingMaterial(): THREE.Material {
  const material = new THREE.MeshBasicMaterial();
  setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });
  return material;
}

function surfaceAt(x: number, material: THREE.Material): Surface {
  const mesh = new THREE.Mesh(GEOMETRY, material);
  mesh.onBeforeRender = () => {};
  setRepeatInstance(mesh.onBeforeRender, {
    isDrawn: () => true,
    lodIndex: () => 0,
    worldBox: (box: THREE.Box3) => void box.makeEmpty(),
  });
  mesh.position.set(x, 0, -5);
  mesh.updateMatrixWorld();
  return { object: mesh, material, group: null, geometry: GEOMETRY };
}

describe('PrepassRepeats', () => {
  it("draws each material's equal surfaces as one draw, whatever the walk's order", () => {
    const [a, b] = [repeatingMaterial(), repeatingMaterial()];
    const surfaces = [surfaceAt(0, a), surfaceAt(0.1, b), surfaceAt(0.2, a), surfaceAt(0.3, b)];

    new PrepassRepeats().merge(surfaces, RENDERER, new THREE.Scene(), CAMERA);

    expect(surfaces.map((surface) => repeatedDrawOf(surface.geometry)?.members.length)).toEqual([2, 2]);
  });
});

describe('a prepass nested in another', () => {
  it("leaves the outer prepass's runs as it merged them", () => {
    const material = repeatingMaterial();
    const repeats = new PrepassRepeats();
    const outer = [surfaceAt(0, material), surfaceAt(0.1, material)];
    repeats.merge(outer, RENDERER, new THREE.Scene(), CAMERA);
    const outerRun = repeatedDrawOf(outer[0]!.geometry)!;
    const members = [...outerRun.members];

    repeats.startDrawing();
    const nested = [surfaceAt(5, material), surfaceAt(6, material)];
    repeats.merge(nested, RENDERER, new THREE.Scene(), CAMERA);
    const nestedRun = repeatedDrawOf(nested[0]!.geometry)!;
    expect(nestedRun).not.toBe(outerRun);
    expect(nestedRun.members).toHaveLength(2);
    repeats.endDrawing();

    repeats.startDrawing();
    repeats.merge([], RENDERER, new THREE.Scene(), CAMERA);
    repeats.endDrawing();

    expect(nestedRun.members).toEqual([]);
    expect(outerRun.members).toEqual(members);
  });
});
