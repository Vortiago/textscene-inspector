import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { drawOrderUserData } from '../drawOrder';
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

function surfaceAt(x: number, material: THREE.Material, groupOrder = 0): Surface {
  const mesh = new THREE.Mesh(GEOMETRY, material);
  mesh.onBeforeRender = () => {};
  setRepeatInstance(mesh.onBeforeRender, {
    isDrawn: () => true,
    lodIndex: () => 0,
    worldBox: (box: THREE.Box3) => void box.makeEmpty(),
  });
  mesh.position.set(x, 0, -5);
  mesh.updateMatrixWorld();
  return {
    object: mesh,
    material,
    group: null,
    geometry: GEOMETRY,
    groupOrder,
    renderOrder: 0,
    materialVariant: 0,
    z: 0,
  };
}

describe('PrepassRepeats', () => {
  it("draws each material's equal surfaces as one draw, whatever the walk's order", () => {
    const [a, b] = [repeatingMaterial(), repeatingMaterial()];
    const surfaces = [surfaceAt(0, a), surfaceAt(0.1, b), surfaceAt(0.2, a), surfaceAt(0.3, b)];

    new PrepassRepeats().merge(surfaces, RENDERER, new THREE.Scene(), CAMERA);

    expect(surfaces.map((surface) => repeatedDrawOf(surface.geometry)?.members.length)).toEqual([2, 2]);
  });

  it('fills no repeat fields for a surface whose material never repeats', () => {
    const surfaces = [surfaceAt(0, new THREE.MeshBasicMaterial())];

    new PrepassRepeats().merge(surfaces, RENDERER, new THREE.Scene(), CAMERA);

    expect(surfaces[0]!.repeat).toBeNull();
  });

  it('draws in the opaque order: priority, then shader and material rank, then the material', () => {
    const ranked = (priority: number, shaderRank: number, materialRank: number) => {
      const material = repeatingMaterial();
      Object.assign(material.userData, drawOrderUserData({ priority, shaderRank, materialRank }));
      return material;
    };
    const materials = [ranked(1, 1, 1), ranked(0, 2, 1), ranked(0, 1, 2), ranked(0, 1, 1)];
    const surfaces = materials.map((material, index) => surfaceAt(index, material));

    new PrepassRepeats().merge(surfaces, RENDERER, new THREE.Scene(), CAMERA);

    expect(surfaces.map((surface) => surface.material)).toEqual([...materials].reverse());
  });

  it('adds the render order to the material priority, as the opaque order does', () => {
    const [first, second, third] = [repeatingMaterial(), repeatingMaterial(), repeatingMaterial()];
    Object.assign(second.userData, drawOrderUserData({ priority: 2, shaderRank: 0, materialRank: 0 }));
    const surfaces = [
      { ...surfaceAt(0, third), renderOrder: 3 },
      surfaceAt(1, second),
      { ...surfaceAt(2, first), renderOrder: 1 },
    ];

    new PrepassRepeats().merge(surfaces, RENDERER, new THREE.Scene(), CAMERA);

    expect(surfaces.map((surface) => surface.material)).toEqual([first, second, third]);
  });

  it('draws a stencil surface last, as the opaque list does', () => {
    const stencil = repeatingMaterial();
    stencil.stencilWrite = true;
    const plain = repeatingMaterial();
    const surfaces = [surfaceAt(0, stencil), surfaceAt(1, plain)];

    new PrepassRepeats().merge(surfaces, RENDERER, new THREE.Scene(), CAMERA);

    expect(surfaces.map((surface) => surface.material)).toEqual([plain, stencil]);
  });
});

describe('the prepass order', () => {
  it("orders by the group order first, as three's list does", () => {
    const [early, late] = [repeatingMaterial(), repeatingMaterial()];
    Object.assign(early.userData, drawOrderUserData({ priority: 0, shaderRank: 1, materialRank: 1 }));
    Object.assign(late.userData, drawOrderUserData({ priority: 0, shaderRank: 2, materialRank: 1 }));
    const [grouped, loose] = [surfaceAt(0, early, 1), surfaceAt(1, late)];
    const surfaces = [grouped, loose];

    new PrepassRepeats().merge(surfaces, RENDERER, new THREE.Scene(), CAMERA);

    expect(surfaces).toEqual([loose, grouped]);
  });

  it("breaks a tie by depth, as three's list does", () => {
    const material = new THREE.MeshBasicMaterial();
    const [far, near] = [surfaceAt(0, material), surfaceAt(0, material)];
    far!.object.position.z = -50;
    far!.object.updateMatrixWorld();
    const surfaces = [far!, near!];

    new PrepassRepeats().merge(surfaces, RENDERER, new THREE.Scene(), CAMERA);

    expect(surfaces[0]).toBe(near);
  });

  it('keeps the last sentinel after a stencil surface, as the opaque list does', () => {
    const stencil = repeatingMaterial();
    stencil.stencilWrite = true;
    const last = Number.MAX_SAFE_INTEGER;
    const sentinel = { ...surfaceAt(0, repeatingMaterial()), renderOrder: last };
    sentinel.object.renderOrder = last;
    const surfaces = [sentinel, surfaceAt(1, stencil)];

    new PrepassRepeats().merge(surfaces, RENDERER, new THREE.Scene(), CAMERA);

    expect(surfaces[1]).toBe(sentinel);
  });
});

describe('a drawn prepass', () => {
  it('lets go of its members when its drawing ends', () => {
    const material = repeatingMaterial();
    const repeats = new PrepassRepeats();
    const surfaces = [surfaceAt(0, material), surfaceAt(0.1, material)];
    repeats.merge(surfaces, RENDERER, new THREE.Scene(), CAMERA);
    const run = repeatedDrawOf(surfaces[0]!.geometry)!;
    repeats.startDrawing();

    repeats.endDrawing();

    expect(run.members).toEqual([]);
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
    repeats.startDrawing();
    repeats.endDrawing();

    expect(nestedRun.members).toEqual([]);
    expect(outerRun.members).toEqual(members);
  });
});
