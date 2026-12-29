import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mutableTransform2D, type Transform2DColumns } from '../godot/math/transform2d';
import { snappedItemOrigin as snap } from '../godot/rendering/pixelSnap';
import type { TscnNode } from '../parser/types';
import type { Node2DLocalTransform } from '../nodes/base/node2d/types';
import { frameOnScreen } from './canvasShader/sceneScreen';
import { node2dGroupMatrix, node2dGroupPropsOf, node2DLocalTransform } from './node2dTransform';
import {
  CANVAS_ITEM_USER_DATA,
  canvasItemUserData,
  REPEAT_COPY_USER_DATA,
  skippedItemsUserData,
  snappedCanvasTransformInto,
} from './snappedCanvasTransform';
import { applyOrthoFrame, orthoFrameForSize } from './viewportRender/viewportFraming';
import { World2DCamera } from './world2D/world2DCamera';

const nodeWith = (properties: object) =>
  ({ name: 'Item', type: 'Node2D', properties, children: [] }) as unknown as TscnNode;

const Y_SORTING = canvasItemUserData(nodeWith({ y_sort_enabled: true }));

function link(parts: Partial<Node2DLocalTransform>, userData: object = CANVAS_ITEM_USER_DATA) {
  const object = new THREE.Object3D();
  node2dGroupMatrix(node2dGroupPropsOf(parts)).decompose(object.position, object.quaternion, object.scale);
  object.updateMatrix();
  object.userData = userData;
  return object;
}

/** The snapped transform of the innermost of `links`, outermost first. */
function drawn(...links: THREE.Object3D[]): Transform2DColumns {
  links.reduce((parent, child) => (parent.add(child), child));
  return snappedCanvasTransformInto(mutableTransform2D(), links.at(-1)!);
}

const SCALED = { position: { x: 100.4, y: 100.6 }, scale: { x: 1.37, y: 1.37 } };

describe('snappedCanvasTransformInto', () => {
  it('rounds the origin of an item, halves up, and keeps its basis', () => {
    const { a, tx, ty } = drawn(link({ position: { x: -2.5, y: 0.5 }, scale: { x: 1.37, y: 1 } }));
    expect([tx, ty]).toEqual([-2, 1]);
    expect(a).toBeCloseTo(1.37);
  });

  it('rounds the parent again before a grandchild (renderer_canvas_cull.cpp:360-365)', () => {
    const { tx, ty } = drawn(
      link(SCALED),
      link({ position: { x: 80.3, y: 0.3 } }),
      link({ position: { x: 50.4, y: 10.6 } })
    );
    expect(tx).toBeCloseTo(snap(100 + 1.37 * 80) + 1.37 * 50, 4);
    expect(ty).toBeCloseTo(snap(101 + 1.37 * 0) + 1.37 * 11, 4);
  });

  it('does not round the parent of an item its own y-sort places (renderer_canvas_cull.cpp:126-130)', () => {
    const { tx } = drawn(
      link(SCALED),
      link({ position: { x: 80.3, y: 0.3 } }, Y_SORTING),
      link({ position: { x: 50.4, y: 10.6 } })
    );
    expect(tx).toBeCloseTo(100 + 1.37 * 80 + 1.37 * 50, 4);
  });

  it('rounds a group that is no item together with the item below it', () => {
    const { tx } = drawn(link({ position: { x: 0.3, y: 0 } }, {}), link({ position: { x: 0.3, y: 0 } }));
    expect(tx).toBe(1);
  });

  it('keeps the fraction of an offset inside an item', () => {
    const { tx } = drawn(link({ position: { x: 0.3, y: 0 } }), link({ position: { x: 7.3, y: 0 } }, {}));
    expect(tx).toBeCloseTo(7.3);
  });

  it('adds the offset of a repeat copy after the rounding, through the basis of its source', () => {
    const { tx } = drawn(
      link(SCALED),
      link({ position: { x: 71.3, y: 0 } }, REPEAT_COPY_USER_DATA),
      link({ position: { x: 10.3, y: 0 } }),
      link({ position: { x: 0.4, y: 0 } })
    );
    expect(tx).toBeCloseTo(snap(100 + 1.37 * 10) + 1.37 * 71.3, 4);
  });

  /** The snapped transform of a child at x `childX` of an item at x 101, under a camera at `zoom`. */
  function drawnAtZoom(zoom: number, childX: number): Transform2DColumns {
    const scene = new THREE.Scene();
    scene.add(link({ position: { x: 101, y: 0 } }));
    const camera = new World2DCamera();
    applyOrthoFrame(camera, orthoFrameForSize({ x: 640 / zoom, y: 360 / zoom }));
    frameOnScreen(scene, camera, { x: 640, y: 360 });
    return drawn(scene.children[0]!, link({ position: { x: childX, y: 0 } }));
  }

  it('rounds in pixels of the target under a zoomed camera (renderer_canvas_cull.cpp:82)', () => {
    expect(drawnAtZoom(1.7, 10.4).tx * 1.7).toBeCloseTo(snap(101 * 1.7) + 10 * 1.7, 3);
  });

  it('keeps an item on the half pixel of the target it stands on, where the next rounding ties', () => {
    expect(drawnAtZoom(1.5, 1).tx * 1.5).toBeCloseTo(153.5, 9);
  });
});

describe('canvasItemUserData', () => {
  it('ends an item without a sort as any item', () => {
    expect(canvasItemUserData(nodeWith({}))).toBe(CANVAS_ITEM_USER_DATA);
  });

  it('marks an item that sorts its children', () => {
    expect(Y_SORTING).toEqual({ canvasStep: 'ySortingItem' });
  });

  it('hands every item one frozen object, so a render never replaces it', () => {
    expect(Object.isFrozen(Y_SORTING)).toBe(true);
    expect(canvasItemUserData(nodeWith({ y_sort_enabled: true }))).toBe(Y_SORTING);
  });
});

describe('skippedItemsUserData', () => {
  const OUTER = SCALED;
  const INNER = { position: { x: 80.3, y: 0.3 } };
  const child = () => link({ position: { x: 50.4, y: 10.6 } });

  /** Where `child` draws below one object that stands for `items`, below an offset that is no item. */
  function drawnBelow(...items: { parts: Partial<Node2DLocalTransform>; ySortEnabled?: boolean }[]) {
    const placed = items.map(({ parts, ySortEnabled = false }) => ({
      local: node2DLocalTransform(parts),
      ySortEnabled,
    }));
    return drawn(offset(), link({}, skippedItemsUserData(placed)), child());
  }
  const offset = () => link({ position: { x: 0.3, y: 0 } }, {});

  function expectSamePlace(found: Transform2DColumns, expected: Transform2DColumns) {
    expect(found.tx).toBeCloseTo(expected.tx, 4);
    expect(found.ty).toBeCloseTo(expected.ty, 4);
    expect(found.a).toBeCloseTo(expected.a, 6);
  }

  it('rounds each of its items as an object of its own', () => {
    const expected = drawn(offset(), link(OUTER), link(INNER), child());
    expectSamePlace(drawnBelow({ parts: OUTER }, { parts: INNER }), expected);
  });

  it('keeps the rule of an item that sorts its children', () => {
    const expected = drawn(offset(), link(OUTER), link(INNER, Y_SORTING), child());
    expectSamePlace(drawnBelow({ parts: OUTER }, { parts: INNER, ySortEnabled: true }), expected);
  });

  it('places nothing for a chain of no item', () => {
    expectSamePlace(drawnBelow(), drawn(offset(), child()));
  });
});
