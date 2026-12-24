import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { drawOrderUserData } from './drawOrder';
import { setDrawPlace } from './drawPlace';
import { setRepeatInstance, type RepeatInstance } from './repeats/repeatSources';
import { RepeatView } from './repeats/surfaceRepeat';
import { fillTransparentKeys, installGodotTransparentOrder, type TransparentDraw } from './transparentOrder';

const CAMERA = new THREE.PerspectiveCamera(70, 1, 0.05, 4000);
CAMERA.updateMatrixWorld();

const VIEW = new RepeatView();
VIEW.lookThrough(CAMERA);

const BOX = new THREE.BoxGeometry();

function alpha(priority = 0): THREE.Material {
  const material = new THREE.MeshBasicMaterial({ transparent: true });
  Object.assign(material.userData, drawOrderUserData({ priority, shaderRank: 0, materialRank: 0 }));
  return material;
}

/** The draw hooks of one geometry instance, whose box is the unit box round `z` on the view axis. */
function instanceAt(z: number, fields: Partial<RepeatInstance> = {}): THREE.Object3D['onBeforeRender'] {
  const hook = () => {};
  const instance: RepeatInstance = {
    isDrawn: () => true,
    lodIndex: () => 0,
    worldBox: (box) => void box.setFromCenterAndSize(new THREE.Vector3(0, 0, z), new THREE.Vector3(1, 1, 1)),
    ...fields,
  };
  setRepeatInstance(hook, instance);
  return hook;
}

/** A draw of `object` as three lists it, with the order fields three copies from it. */
function itemOf(object: THREE.Mesh, group: THREE.GeometryGroup | null = null): TransparentDraw {
  const material = Array.isArray(object.material) ? object.material[group!.materialIndex!]! : object.material;
  return {
    id: object.id,
    object,
    geometry: object.geometry,
    material,
    group,
    groupOrder: 0,
    renderOrder: object.renderOrder,
  };
}

/** A mesh at `z` on the view axis, drawn with the hooks of `instance`, or of none. */
function meshAt(z: number, instance?: THREE.Object3D['onBeforeRender'], material = alpha()): THREE.Mesh {
  const mesh = new THREE.Mesh(BOX, material);
  if (instance) mesh.onBeforeRender = instance;
  mesh.position.set(0, 0, z);
  mesh.updateMatrixWorld();
  return mesh;
}

type TransparentOrder = (a: TransparentDraw, b: TransparentDraw) => number;

/** The sort `installGodotTransparentOrder` gives a renderer. */
function godotTransparentOrder(): TransparentOrder {
  let order: TransparentOrder | null = null;
  installGodotTransparentOrder({
    setTransparentSort: (given: TransparentOrder) => (order = given),
  } as unknown as THREE.WebGLRenderer);
  return order!;
}

function sorted(items: TransparentDraw[]): TransparentDraw[] {
  fillTransparentKeys(items, VIEW);
  return items.sort(godotTransparentOrder());
}

describe("Godot's alpha order", () => {
  it('draws the farther instance first', () => {
    const near = itemOf(meshAt(-3, instanceAt(-3)));
    const far = itemOf(meshAt(-8, instanceAt(-8)));

    expect(sorted([near, far])).toEqual([far, near]);
  });

  it("draws each surface of an instance at the depth of the instance's box", () => {
    const instance = instanceAt(-5);
    const nearSurface = itemOf(meshAt(-2, instance));
    const farSurface = itemOf(meshAt(-9, instance));
    const between = itemOf(meshAt(-6, instanceAt(-6)));

    expect(sorted([nearSurface, farSurface, between]).slice(0, 1)).toEqual([between]);
  });

  it('draws a lower render priority first, whatever the depth', () => {
    const nearFirst = itemOf(meshAt(-3, instanceAt(-3), alpha(-1)));
    const far = itemOf(meshAt(-8, instanceAt(-8), alpha(0)));

    expect(sorted([far, nearFirst])).toEqual([nearFirst, far]);
  });

  it('adds the render order a Sprite3D or a Label3D sets to its priority', () => {
    const spriteAt = (z: number, renderOrder: number) => {
      const sprite = meshAt(z, instanceAt(z));
      sprite.renderOrder = renderOrder;
      return itemOf(sprite);
    };
    const [first, third] = [spriteAt(-8, 1), spriteAt(-5, 3)];
    const second = itemOf(meshAt(-3, instanceAt(-3), alpha(2)));

    expect(sorted([third, second, first])).toEqual([first, second, third]);
  });

  it('draws the later surface of a mesh first, by the index Godot gives it', () => {
    const geometry = BOX.clone();
    const mesh = new THREE.Mesh(geometry, [alpha(), alpha()]);
    mesh.onBeforeRender = instanceAt(-5);
    setDrawPlace(mesh, { pass: 0, surfaceIndices: [4, 1] });
    const [first, second] = [itemOf(mesh, geometry.groups[0]!), itemOf(mesh, geometry.groups[1]!)];

    expect(sorted([second, first])).toEqual([first, second]);
  });

  it('draws a later pass of a surface before the surface', () => {
    const instance = instanceAt(-5);
    const surface = meshAt(-5, instance);
    const link = meshAt(-5, instance);
    setDrawPlace(surface, { pass: 0 });
    setDrawPlace(link, { pass: 1 });
    const [surfaceDraw, linkDraw] = [itemOf(surface), itemOf(link)];

    expect(sorted([surfaceDraw, linkDraw])).toEqual([linkDraw, surfaceDraw]);
  });

  it('keeps the draws of each of two instances at one depth together', () => {
    const [first, second] = [instanceAt(-5), instanceAt(-5)];
    const [firstSurface, firstLink] = [meshAt(-5, first), meshAt(-5, first)];
    const [secondSurface, secondLink] = [meshAt(-5, second), meshAt(-5, second)];
    for (const link of [firstLink, secondLink]) setDrawPlace(link, { pass: 1 });
    const draws = [firstSurface, secondSurface, firstLink, secondLink].map((mesh) => itemOf(mesh));

    expect(sorted([...draws]).map((draw) => draw.object)).toEqual([
      firstLink,
      firstSurface,
      secondLink,
      secondSurface,
    ]);
  });

  it('orders two instances at one depth by the list of this render, whatever an earlier one listed', () => {
    const [first, second] = [meshAt(-5, instanceAt(-5)), meshAt(-5, instanceAt(-5))];
    sorted([itemOf(second)]);

    expect(sorted([itemOf(first), itemOf(second)]).map(({ object }) => object)).toEqual([first, second]);
  });

  it('keeps the surfaces of each of two draws at one depth together under hooks that many share', () => {
    const shared = instanceAt(-5, { isShared: true });
    const [first, second] = [meshAt(-5, shared), meshAt(-5, shared)];
    const [surface0, surface1] = BOX.groups as [THREE.GeometryGroup, THREE.GeometryGroup];
    for (const mesh of [first, second]) {
      mesh.material = [alpha(), alpha()];
      setDrawPlace(mesh, { pass: 0 });
    }
    const draws = [first, second].flatMap((mesh) => [itemOf(mesh, surface0), itemOf(mesh, surface1)]);

    expect(sorted([...draws]).map(({ object }) => object)).toEqual([first, first, second, second]);
  });

  it('draws a link of a near instance after the surface of a farther one', () => {
    const near = instanceAt(-3);
    const nearSurface = meshAt(-3, near);
    const nearLink = meshAt(-3, near);
    setDrawPlace(nearSurface, { pass: 0 });
    setDrawPlace(nearLink, { pass: 1 });
    const farSurface = itemOf(meshAt(-8, instanceAt(-8)));
    const [surfaceDraw, linkDraw] = [itemOf(nearSurface), itemOf(nearLink)];

    expect(sorted([surfaceDraw, linkDraw, farSurface])).toEqual([farSurface, linkDraw, surfaceDraw]);
  });

  it("keeps three's order of the groups of a draw that belongs to no instance", () => {
    const geometry = BOX.clone();
    const canvasItem = new THREE.Mesh(geometry, [alpha(), alpha()]);
    const [first, second] = [
      itemOf(canvasItem, geometry.groups[0]!),
      itemOf(canvasItem, geometry.groups[1]!),
    ];

    expect(sorted([first, second])).toEqual([first, second]);
  });

  it('measures a draw that belongs to no instance to the centre of its own box', () => {
    const farOrigin = new THREE.Mesh(BOX.clone().translate(0, 0, 6), alpha());
    farOrigin.position.set(0, 0, -8);
    farOrigin.updateMatrixWorld();
    const [nearBox, farBox] = [itemOf(farOrigin), itemOf(meshAt(-3))];

    expect(sorted([nearBox, farBox])).toEqual([farBox, nearBox]);
  });

  it("puts three's group order before every Godot key", () => {
    const later = { ...itemOf(meshAt(-8, instanceAt(-8), alpha(-1))), groupOrder: 1 };
    const earlier = itemOf(meshAt(-3, instanceAt(-3)));

    expect(sorted([later, earlier])).toEqual([earlier, later]);
  });
});

describe('installGodotTransparentOrder', () => {
  const rendererWithSort = () => {
    const setTransparentSort = vi.fn();
    return { setTransparentSort } as unknown as THREE.WebGLRenderer;
  };

  it('gives the renderer an order that draws the farther of two draws first', () => {
    const renderer = rendererWithSort();
    installGodotTransparentOrder(renderer);
    const order = vi.mocked(renderer.setTransparentSort).mock.calls[0]![0]!;
    const items = [itemOf(meshAt(-3, instanceAt(-3))), itemOf(meshAt(-8, instanceAt(-8)))];
    fillTransparentKeys(items, VIEW);

    expect(Math.sign(order(items[0], items[1]))).toBe(1);
  });

  it("replaces a host's own transparent sort", () => {
    const renderer = rendererWithSort();
    const hostSort = () => 0;
    renderer.setTransparentSort(hostSort);
    installGodotTransparentOrder(renderer);

    expect(vi.mocked(renderer.setTransparentSort).mock.calls.at(-1)![0]).not.toBe(hostSort);
  });

  it('gives every renderer the one order', () => {
    const [first, second] = [rendererWithSort(), rendererWithSort()];
    installGodotTransparentOrder(first);
    installGodotTransparentOrder(second);

    expect(vi.mocked(second.setTransparentSort).mock.calls[0]![0]).toBe(
      vi.mocked(first.setTransparentSort).mock.calls[0]![0]
    );
  });
});
