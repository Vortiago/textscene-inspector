/**
 * A `y_sort_enabled` Control draws its Control children in y order, as Godot's
 * `_collect_ysort_children` does for any CanvasItem (`renderer_canvas_cull.cpp:110-160`):
 * the child whose canvas item origin is lower on screen draws later, and equal y keeps tree order.
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { TscnParser } from '../../../parser/TscnParser';
import { compareKeys, paintKey } from '../../testing/paintOrder';
import { settleLoads } from '../../testing/settleLoads';

import '../../nodes/index';
import '../index';
import { DispatchedScene } from '../../testing/DispatchedScene';
import { createSceneGraphFromTscnScene } from '../../../core/SceneGraph.testkit';

/** A 40 px square ColorRect whose top edge sits at `top`. */
function rect(name: string, top: number, extra = ''): string {
  return `[node name="${name}" type="ColorRect" parent="."]
offset_top = ${top}
offset_right = 40.0
offset_bottom = ${top + 40}
${extra}`;
}

/** Renders both walks for `tscn` and returns the root of the drawn objects. */
async function render(tscn: string): Promise<THREE.Object3D | undefined> {
  const parsed = new TscnParser().parse(tscn);
  const fake = createFakeResourceLoader();
  const renderer = await ReactThreeTestRenderer.create(
    <DispatchedScene
      sceneGraph={createSceneGraphFromTscnScene(parsed)}
      workspace="2d"
      loader={fake.loader}
      drawsControls
    />
  );
  return renderer.scene.children[0]?.instance.parent ?? undefined;
}

/** The mesh found under `name`. Throws when there is none, as when a load has not landed. */
function meshNamed(meshes: ReadonlyMap<string, THREE.Object3D>, name: string): THREE.Object3D {
  const mesh = meshes.get(name);
  if (!mesh)
    throw new Error(`expected a mesh under ${name}, found none among ${[...meshes.keys()].join(', ')}`);
  return mesh;
}

/** The draw key of the mesh under each named node. */
function paintKeysIn(root: THREE.Object3D | undefined, names: readonly string[]) {
  const meshes = new Map<string, THREE.Object3D>();
  root?.traverse((object: THREE.Object3D) => {
    if (!(object as THREE.Mesh).isMesh) return;
    for (let up = object.parent; up; up = up.parent) {
      const name = names.find((n) => up!.name === n || up!.name.endsWith(`:${n}`));
      if (name) meshes.set(name, object);
    }
  });
  return Object.fromEntries(names.map((name) => [name, paintKey(meshNamed(meshes, name))]));
}

/** The keys of the frame `create` commits, effects flushed: no load lands first, so Controls alone. */
async function firstFramePaintKeysOf(tscn: string, names: readonly string[]) {
  return paintKeysIn(await render(tscn), names);
}

/** The keys once loads settle: a Node2D draws through a lazily loaded shader module. */
async function paintKeysOf(tscn: string, names: readonly string[]) {
  const root = await render(tscn);
  await settleLoads();
  return paintKeysIn(root, names);
}

const rootControl = (sorted: boolean) => `[gd_scene format=3]

[node name="Root" type="Control"]
y_sort_enabled = ${sorted}
`;

describe('a y_sort_enabled Control draws its Control children in y order', () => {
  it('draws a lower child over a higher one authored after it', async () => {
    const keys = await firstFramePaintKeysOf(rootControl(true) + rect('Low', 100) + rect('High', 0), [
      'Low',
      'High',
    ]);
    expect(compareKeys(keys.High!, keys.Low!)).toBeLessThan(0);
  });

  it('keeps tree order when the sort y is equal', async () => {
    const keys = await firstFramePaintKeysOf(rootControl(true) + rect('First', 50) + rect('Second', 50), [
      'First',
      'Second',
    ]);
    expect(compareKeys(keys.First!, keys.Second!)).toBeLessThan(0);
  });

  it('keeps tree order without y_sort_enabled', async () => {
    const keys = await firstFramePaintKeysOf(rootControl(false) + rect('Low', 100) + rect('High', 0), [
      'Low',
      'High',
    ]);
    expect(compareKeys(keys.Low!, keys.High!)).toBeLessThan(0);
  });
});

describe('a y_sort_enabled Control merges its y-sorted Control children into one sort', () => {
  it('interleaves a nested y-sorted Control child with its parent siblings', async () => {
    const tscn =
      rootControl(true) +
      `[node name="Inner" type="Control" parent="."]
y_sort_enabled = true
offset_top = 100.0

` +
      `[node name="Deep" type="ColorRect" parent="Inner"]
offset_right = 40.0
offset_bottom = 40.0

` +
      rect('Mid', 50);
    const keys = await firstFramePaintKeysOf(tscn, ['Deep', 'Mid']);
    expect(compareKeys(keys.Mid!, keys.Deep!)).toBeLessThan(0);
  });

  it('sorts a Node2D child with the Control children', async () => {
    const tscn =
      rootControl(true) +
      `[node name="Sprite" type="Polygon2D" parent="."]
position = Vector2(0, 100)
polygon = PackedVector2Array(0, 0, 8, 0, 8, 8)

` +
      rect('Low', 50);
    const keys = await paintKeysOf(tscn, ['Low', 'Sprite']);
    expect(compareKeys(keys.Low!, keys.Sprite!)).toBeLessThan(0);
  });
});

describe('a y-sorted Control root sorts the Controls of its nested sorts with its own', () => {
  it('draws a lower child over a higher one authored after it, nested sorts merged', async () => {
    const tscn =
      rootControl(true) +
      `[node name="Inner" type="Control" parent="."]
y_sort_enabled = true
offset_top = 100.0

` +
      `[node name="Deep" type="ColorRect" parent="Inner"]
offset_right = 40.0
offset_bottom = 40.0

` +
      rect('Mid', 50);
    const keys = await firstFramePaintKeysOf(tscn, ['Deep', 'Mid']);
    expect(compareKeys(keys.Mid!, keys.Deep!)).toBeLessThan(0);
  });
});

describe('a locally sorted item keeps its own children inside its run', () => {
  it('draws every child of a higher item under the lower item', async () => {
    const tscn =
      rootControl(true) +
      `[node name="Child" type="Control" parent="Box"]

[node name="Last" type="ColorRect" parent="Box"]
offset_right = 10.0
offset_bottom = 10.0

` +
      rect('Low', 100);
    const withBox = tscn.replace(
      rootControl(true),
      `${rootControl(true)}[node name="Box" type="Control" parent="."]\noffset_top = 10.0\n\n`
    );
    const keys = await firstFramePaintKeysOf(withBox, ['Last', 'Low']);
    expect(compareKeys(keys.Last!, keys.Low!)).toBeLessThan(0);
  });

  it('compares absolute z, from the z of the sort root', async () => {
    const tscn =
      `[gd_scene format=3]

[node name="Root" type="Control"]
y_sort_enabled = true
z_index = 5
` +
      rect('Absolute', 100, 'z_as_relative = false\nz_index = 3\n') +
      rect('Relative', 0);
    const keys = await firstFramePaintKeysOf(tscn, ['Absolute', 'Relative']);
    expect(compareKeys(keys.Absolute!, keys.Relative!)).toBeLessThan(0);
  });

  it('moves a nested sort with the non-sorted item the outer sort moved', async () => {
    const node = (name: string, parent: string, top: number, extra = '') =>
      `[node name="${name}" type="Control" parent="${parent}"]\n${extra}offset_top = ${top}.0\n\n`;
    const leaf = (name: string, parent: string, top: number) =>
      `[node name="${name}" type="ColorRect" parent="${parent}"]\noffset_top = ${top}.0\noffset_right = 40.0\noffset_bottom = ${top + 40}.0\n\n`;
    const tscn =
      rootControl(true) +
      node('A', '.', 100) +
      node('B', 'A', 0, 'y_sort_enabled = true\n') +
      leaf('B1', 'A/B', 40) +
      leaf('B2', 'A/B', 0) +
      leaf('C1', '.', 0) +
      leaf('C2', '.', 0) +
      leaf('C', '.', 0);
    const keys = await firstFramePaintKeysOf(tscn, ['B1', 'B2', 'C']);
    expect(compareKeys(keys.C!, keys.B2!)).toBeLessThan(0);
    expect(compareKeys(keys.B2!, keys.B1!)).toBeLessThan(0);
  });
});

describe('a Control at the root of the walk, inside an entry the world sort moved', () => {
  it('draws with the Node2D entry it hangs under, over a sibling that sorts above it', async () => {
    const tscn = `[gd_scene format=3]

[node name="Root" type="Node2D"]
y_sort_enabled = true

[node name="Holder" type="Node2D" parent="."]
position = Vector2(0, 200)

[node name="Low" type="ColorRect" parent="Holder"]
offset_right = 40.0
offset_bottom = 40.0

[node name="Ball" type="Polygon2D" parent="."]
position = Vector2(0, 100)
polygon = PackedVector2Array(0, 0, 8, 0, 8, 8)
`;
    const keys = await paintKeysOf(tscn, ['Ball', 'Low']);
    expect(compareKeys(keys.Ball!, keys.Low!)).toBeLessThan(0);
  });
});
