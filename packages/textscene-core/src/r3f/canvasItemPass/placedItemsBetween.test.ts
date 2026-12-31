import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../parser/TscnParser';
import type { TscnScene } from '../../parser/types';
import { liveTreeOf } from '../liveSceneTree';
import { contextOver, runPass } from '../liveSceneTree.testkit';
import { canvasItemPass } from './canvasItemPass';
import { placedItemsBetween, placementOfItems } from './placedItemsBetween';
import { composedPlacement as composed } from '../controls/native/testing/composedPlacement';
import '../nodes/index';

function sceneOf(body: string): TscnScene {
  return new TscnParser().parse(`[gd_scene format=3]\n\n${body}`);
}

const itemsBetween = (scene: TscnScene, above: string | null, itemParent: string) =>
  placedItemsBetween(
    runPass(canvasItemPass, liveTreeOf(scene.nodes, contextOver(scene, {}))),
    above,
    itemParent
  );

function between(scene: TscnScene, above: string | null, itemParent: string) {
  return composed(itemsBetween(scene, above, itemParent));
}

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

/** A root `Root` with `Outer`, then `Inner`, below it, each with its own lines. */
function chainUnderRoot(outer: string, inner: string): TscnScene {
  return sceneOf(`[node name="Root" type="Node2D"]
position = Vector2(1000, 1000)

[node name="Outer" type="Node2D" parent="."]
${outer}

[node name="Inner" type="Node2D" parent="Outer"]
${inner}
`);
}

describe('placedItemsBetween', () => {
  it('composes the transforms outermost first, and stops below `above`', () => {
    const scene = chainUnderRoot(
      `position = Vector2(100, 0)\nrotation = ${Math.PI / 2}`,
      'position = Vector2(10, 0)'
    );
    const transform = between(scene, 'Root', 'Root/Outer/Inner');
    // Inner's origin (10, 0) turns a quarter to (0, 10), then moves by (100, 0).
    expect(transform.tx).toBeCloseTo(100, 5);
    expect(transform.ty).toBeCloseTo(10, 5);
    expect(transform.c).toBeCloseTo(-1, 5);
  });

  it('lists each item apart, with its own sort, so that each origin can round (renderer_canvas_cull.cpp:360-365)', () => {
    const scene = chainUnderRoot(
      'position = Vector2(0.4, 0)\ny_sort_enabled = true',
      'position = Vector2(0.4, 0)'
    );
    const items = itemsBetween(scene, 'Root', 'Root/Outer/Inner');
    expect(items.map(({ local, ySortEnabled }) => [local.tx, ySortEnabled])).toEqual([
      [expect.closeTo(0.4), true],
      [expect.closeTo(0.4), false],
    ]);
  });

  it('adds no transform for a Control link, whose solved rect the caller composes', () => {
    const scene = sceneOf(`[node name="Root" type="Node2D"]

[node name="Link" type="Control" parent="."]
offset_left = 300.0
offset_top = 200.0
`);
    expect(between(scene, null, 'Root/Link')).toEqual(IDENTITY);
  });

  it('starts the chain at a `top_level` link, leaving out the links above it', () => {
    const scene = sceneOf(`[node name="Root" type="Node2D"]

[node name="Tinted" type="Node2D" parent="."]
position = Vector2(300, 200)

[node name="Top" type="Node2D" parent="Tinted"]
top_level = true
position = Vector2(50, 60)
`);
    expect(between(scene, null, 'Root/Tinted/Top')).toMatchObject({ tx: 50, ty: 60 });
  });

  it('gives the identity for a parent that is `above`', () => {
    const scene = chainUnderRoot('position = Vector2(5, 5)', '');
    expect(between(scene, 'Root/Outer', 'Root/Outer')).toEqual(IDENTITY);
  });
});

describe('placementOfItems', () => {
  const moved = (tx: number, a = 1) => ({ local: { ...IDENTITY, tx, a }, ySortEnabled: false });

  it('moves the origin of an inner item through the basis of the outer', () => {
    expect(placementOfItems([moved(10, 2), moved(5)])).toEqual({ ...IDENTITY, a: 2, tx: 20 });
  });

  it('keeps the transform of a lone item', () => {
    expect(placementOfItems([moved(7)])).toEqual({ ...IDENTITY, tx: 7 });
  });

  it('is the identity for no item', () => {
    expect(placementOfItems([])).toEqual(IDENTITY);
  });
});
