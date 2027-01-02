import * as THREE from 'three';
import { FIRST_OPAQUE_STEP, LAST_OPAQUE_STEP } from '../../godot/rendering/forwardClustered.js';
import { WebGLRenderList } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import type { RenderItem } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { describe, expect, it } from 'vitest';
import { compareOpaqueOrder, installGodotOpaqueOrder, type OpaqueDraw } from './opaqueOrder';
import { drawOrderUserData } from './drawOrder';
import type { OpaqueDrawKey } from '../../godot/rendering/drawSort';
import { createFirstOpaqueSentinel, createLastOpaqueSentinel } from './opaqueSentinel';
import { nearestGroupOrder } from '../../r3f/testing/paintOrder';

const CAMERA = new THREE.PerspectiveCamera();

type OpaqueOrder = (a: RenderItem, b: RenderItem) => number;

/** The sort `installGodotOpaqueOrder` gives a renderer. */
function godotOpaqueOrder(): OpaqueOrder {
  let order: OpaqueOrder | null = null;
  installGodotOpaqueOrder({
    setOpaqueSort: (given: OpaqueOrder) => (order = given),
  } as unknown as THREE.WebGLRenderer);
  return order!;
}

/** three's list as its JavaScript has it: its types lack the camera of `push` (`WebGLRenderLists.js:122`). */
interface RenderList {
  init(): void;
  push(
    ...item: [THREE.Object3D, THREE.BufferGeometry, THREE.Material, number, number, null, THREE.Camera]
  ): void;
  sort(
    customOpaqueSort: ((a: RenderItem, b: RenderItem) => number) | null,
    customTransparentSort: null
  ): void;
  readonly opaque: readonly { object: THREE.Object3D }[];
}

/** The opaque list three draws for `scene`, sorted by `order`, or by three's own sort for null. */
function sortedOpaqueList(scene: THREE.Scene, order: OpaqueOrder | null): THREE.Object3D[] {
  const list = new (WebGLRenderList as unknown as new () => RenderList)();
  list.init();
  scene.updateMatrixWorld();
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const z = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).z;
    list.push(
      mesh,
      mesh.geometry,
      mesh.material as THREE.Material,
      nearestGroupOrder(mesh),
      -z,
      null,
      CAMERA
    );
  });
  list.sort(order, null);
  return list.opaque.map((item) => item.object);
}

/** A mesh at `z` and `renderOrder`, whose material has a stencil state when `usesStencil` holds. */
function surface({ renderOrder = 0, z = 0, usesStencil = false, material = new THREE.MeshBasicMaterial() }) {
  material.stencilWrite = usesStencil;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  mesh.renderOrder = renderOrder;
  mesh.position.z = z;
  return mesh;
}

describe('Godot’s opaque order', () => {
  it('collects the reads before the prepass and shows its results to effects in any mount order', () => {
    const effects = createFirstOpaqueSentinel('Effects', FIRST_OPAQUE_STEP.screenSpaceEffects, () => {});
    const depth = createFirstOpaqueSentinel('Depth', FIRST_OPAQUE_STEP.depthPrepass, () => {});
    const reads = createFirstOpaqueSentinel('Reads', FIRST_OPAQUE_STEP.backBufferReads, () => {});
    const mesh = surface({ usesStencil: true });
    const scene = new THREE.Scene().add(effects, mesh, reads, depth);

    expect(sortedOpaqueList(scene, godotOpaqueOrder())).toEqual([reads.mesh, depth.mesh, effects.mesh, mesh]);
  });

  it('draws a surface that tests the stencil after one that does not, whatever their render orders', () => {
    const stencil = surface({ renderOrder: -5, usesStencil: true });
    const plain = surface({ renderOrder: 5 });
    expect(sortedOpaqueList(new THREE.Scene().add(stencil, plain), godotOpaqueOrder())).toEqual([
      plain,
      stencil,
    ]);
  });

  it('keeps the sentinels at the ends of the list around a stencil surface', () => {
    const first = createFirstOpaqueSentinel('First', FIRST_OPAQUE_STEP.depthPrepass, () => {});
    const last = createLastOpaqueSentinel('Last', LAST_OPAQUE_STEP.backBufferCopy, () => {});
    const stencil = surface({ usesStencil: true });
    const scene = new THREE.Scene().add(last, stencil, first);
    expect(sortedOpaqueList(scene, godotOpaqueOrder())).toEqual([first.mesh, stencil, last.mesh]);
  });

  it('keeps the last sentinel last against a stencil surface in a Group of the top order', () => {
    const last = createLastOpaqueSentinel('Last', LAST_OPAQUE_STEP.backBufferCopy, () => {});
    const stencil = surface({ usesStencil: true });
    const gizmo = new THREE.Group().add(stencil);
    gizmo.renderOrder = Number.MAX_SAFE_INTEGER;
    expect(sortedOpaqueList(new THREE.Scene().add(last, gizmo), godotOpaqueOrder())).toEqual([
      stencil,
      last.mesh,
    ]);
  });

  it("runs the last sentinels in Godot's order, whatever order they were made in", () => {
    const restore = createLastOpaqueSentinel('Restore', LAST_OPAQUE_STEP.colourDepthRestore, () => {});
    const copy = createLastOpaqueSentinel('Copy', LAST_OPAQUE_STEP.backBufferCopy, () => {});
    const scatter = createLastOpaqueSentinel('Scatter', LAST_OPAQUE_STEP.subsurfaceScattering, () => {});
    const scene = new THREE.Scene().add(restore, copy, scatter);
    expect(sortedOpaqueList(scene, godotOpaqueOrder())).toEqual([scatter.mesh, copy.mesh, restore.mesh]);
  });

  it('draws a lower material priority first, then a lower shader rank, then a lower material rank', () => {
    const made = (order: OpaqueDrawKey) =>
      surface({ material: new THREE.MeshBasicMaterial({ userData: drawOrderUserData(order) }) });
    const priorityOne = made({ priority: 1, shaderRank: 1, materialRank: 1 });
    const lateShader = made({ priority: 0, shaderRank: 3, materialRank: 1 });
    const lateMaterial = made({ priority: 0, shaderRank: 2, materialRank: 2 });
    const first = made({ priority: 0, shaderRank: 2, materialRank: 1 });
    const scene = new THREE.Scene().add(priorityOne, lateShader, lateMaterial, first);
    expect(sortedOpaqueList(scene, godotOpaqueOrder())).toEqual([
      first,
      lateMaterial,
      lateShader,
      priorityOne,
    ]);
  });

  it('sorts a draw with no rank before a ranked one at equal priority, in three’s own order', () => {
    const ranked = surface({
      z: -9,
      material: new THREE.MeshBasicMaterial({
        userData: drawOrderUserData({ priority: 0, shaderRank: 1, materialRank: 1 }),
      }),
    });
    const unranked = surface({ z: -1 });
    expect(sortedOpaqueList(new THREE.Scene().add(ranked, unranked), godotOpaqueOrder())).toEqual([
      unranked,
      ranked,
    ]);
  });

  it('keeps three’s order for items with whole and fractional render orders and no rank', () => {
    const scene = new THREE.Scene().add(
      surface({ renderOrder: 0.25, z: -1 }),
      surface({ renderOrder: 0.5 }),
      surface({ renderOrder: 1, z: -2 }),
      surface({ renderOrder: -0.125, z: 2 }),
      surface({ renderOrder: 0, z: 1 })
    );
    expect(sortedOpaqueList(scene, godotOpaqueOrder())).toEqual(sortedOpaqueList(scene, null));
  });

  it('sorts as three does when no surface tests the stencil', () => {
    const shared = new THREE.MeshBasicMaterial();
    const scene = new THREE.Scene().add(
      surface({ renderOrder: 2, z: -1 }),
      surface({ z: -3, material: shared }),
      surface({ z: -2, material: shared }),
      surface({ renderOrder: -1, z: 1 }),
      surface({ z: 0 })
    );
    expect(sortedOpaqueList(scene, godotOpaqueOrder())).toEqual(sortedOpaqueList(scene, null));
  });
});

describe('compareOpaqueOrder', () => {
  const material = new THREE.MeshBasicMaterial();
  const draw = (fields: Partial<OpaqueDraw> = {}): OpaqueDraw => ({
    object: new THREE.Object3D(),
    material,
    groupOrder: 0,
    renderOrder: 0,
    materialVariant: 0,
    z: 0,
    ...fields,
  });

  it('draws the nearer of two equal draws first', () => {
    expect(Math.sign(compareOpaqueOrder(draw({ z: 0.2 }), draw({ z: 0.8 })))).toBe(-1);
  });

  it('orders by the group order before the stencil state', () => {
    const stencil = new THREE.MeshBasicMaterial({ stencilWrite: true });

    expect(Math.sign(compareOpaqueOrder(draw({ material: stencil }), draw({ groupOrder: 1 })))).toBe(-1);
  });

  const ranked = (order: OpaqueDrawKey) =>
    draw({ material: new THREE.MeshBasicMaterial({ userData: drawOrderUserData(order) }) });

  it('orders by priority before the shader and material ranks', () => {
    const first = ranked({ priority: 0, shaderRank: 2, materialRank: 2 });
    const second = ranked({ priority: 1, shaderRank: 1, materialRank: 1 });

    expect(Math.sign(compareOpaqueOrder(first, second))).toBe(-1);
  });

  it('draws a negative priority before 127, as the key stores the priority plus 128', () => {
    const highest = ranked({ priority: 127, shaderRank: 1, materialRank: 1 });
    const negative = ranked({ priority: -1, shaderRank: 1, materialRank: 1 });

    expect(Math.sign(compareOpaqueOrder(negative, highest))).toBe(-1);
  });

  it("adds the material's priority to the render order a Sprite3D sets as its render_priority", () => {
    const sprite = (renderOrder: number) => ({
      ...ranked({ priority: 0, shaderRank: 1, materialRank: 1 }),
      renderOrder,
    });
    const [first, third] = [sprite(1), sprite(3)];
    const second = ranked({ priority: 2, shaderRank: 1, materialRank: 1 });

    expect([third, second, first].sort(compareOpaqueOrder)).toEqual([first, second, third]);
  });

  it('lets the shader rank decide between a render order and an equal material priority', () => {
    const mesh = ranked({ priority: 1, shaderRank: 2, materialRank: 1 });
    const sprite = { ...ranked({ priority: 0, shaderRank: 1, materialRank: 1 }), renderOrder: 1 };

    expect(Math.sign(compareOpaqueOrder(sprite, mesh))).toBe(-1);
  });

  it('orders two materials of equal ranks by their ids', () => {
    const order = { priority: 0, shaderRank: 1, materialRank: 1 };
    const [older, newer] = [ranked(order), ranked(order)];

    expect(Math.sign(compareOpaqueOrder(newer, older))).toBe(1);
  });

  it('ties two equal draws at the same depth (edge case)', () => {
    expect(compareOpaqueOrder(draw(), draw())).toBe(0);
  });
});
