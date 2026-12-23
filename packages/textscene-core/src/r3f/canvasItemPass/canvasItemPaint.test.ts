/**
 * The paint pass: a tree in, and the nodes in the order their own pixels draw out, as
 * `_cull_canvas_item` visits them (`renderer_canvas_cull.cpp:477-490`).
 */
import { describe, expect, it } from 'vitest';
import '../sceneLiveTree';
import { openScene } from '../../scene/openScene';
import { variant } from '../../scene/variant';
import { TscnParser } from '../../parser/TscnParser';
import type { TscnScene } from '../../parser/types';
import { liveTreeOf } from '../liveSceneTree';
import { contextOver, runPass, sourcesOver } from '../liveSceneTree.testkit';
import { canvasPaintPass, canvasPaintPassFrom, type CanvasItemPaint } from './canvasItemPaint';
import '../nodes/index';
import '../controls/index';

function parsed(body: string): TscnScene {
  return new TscnParser().parse(`[gd_scene format=3]\n\n${body}`);
}

function paintOver(main: TscnScene, scenes: Readonly<Record<string, TscnScene>> = {}) {
  return runPass(canvasPaintPass, liveTreeOf(main.nodes, contextOver(main, scenes)));
}

/** The live paths in the order their own pixels draw, with `extra` pieces placed by their sequence. */
function inPaintOrder(
  paint: ReadonlyMap<string, CanvasItemPaint>,
  extra: ReadonlyMap<string, number> = new Map()
): string[] {
  const own = [...paint].map(([path, item]) => [path, item.own] as const);
  return [...own, ...extra].sort((a, b) => a[1] - b[1]).map(([path]) => path);
}

function paintAt(paint: ReadonlyMap<string, CanvasItemPaint>, path: string): CanvasItemPaint {
  const item = paint.get(path);
  if (!item) throw new Error(`expected paint at ${path}, got ${[...paint.keys()].join(', ')}`);
  return item;
}

describe('canvasPaintPass: tree order', () => {
  it('keeps every unchanged paint after a host write', async () => {
    const scene = openScene({
      source:
        '[gd_scene format=3]\n[node name="Root" type="Node2D"]\n' +
        '[node name="A" type="Node2D" parent="."]\n[node name="B" type="Node2D" parent="."]',
      provider: { loadResource: async () => null },
    });
    const paint = () => {
      const graph = scene.written()!;
      const main = graph.scenes.get(graph.rootScene)!;
      return runPass(canvasPaintPass, liveTreeOf(main.nodes, { ...sourcesOver(), ...main }));
    };
    const before = paint();
    await scene.getNode('A').set('position', variant('Vector2(3, 4)'));
    const after = paint();
    for (const [path, item] of before) expect(paintAt(after, path)).toBe(item);
  });

  it('draws a show_behind_parent child before its parent and the others after it', () => {
    const paint = paintOver(
      parsed(`[node name="Root" type="Node2D"]

[node name="Ahead" type="Node2D" parent="."]

[node name="Behind" type="Node2D" parent="."]
show_behind_parent = true

[node name="Inside" type="Node2D" parent="Behind"]
`)
    );
    expect(inPaintOrder(paint)).toEqual(['Root/Behind', 'Root/Behind/Inside', 'Root', 'Root/Ahead']);
    expect(paintAt(paint, 'Root').behind).toEqual([paintAt(paint, 'Root/Behind').range]);
  });

  it('draws every child of a CanvasGroup before the group', () => {
    const paint = paintOver(
      parsed(`[node name="Root" type="Node2D"]

[node name="Group" type="CanvasGroup" parent="."]

[node name="A" type="Node2D" parent="Group"]

[node name="B" type="Node2D" parent="Group"]
`)
    );
    expect(inPaintOrder(paint)).toEqual(['Root', 'Root/Group/A', 'Root/Group/B', 'Root/Group']);
  });

  it('holds the runs of the layers of a TileMap before its authored children', () => {
    const paint = paintOver(
      parsed(`[node name="Map" type="TileMap"]
layer_0/name = "a"
layer_1/name = "b"
layer_2/name = "c"

[node name="Child" type="Node2D" parent="."]
`)
    );
    const map = paintAt(paint, 'Map');
    const layers = [0, 1, 2].map((index) => paintAt(paint, `Map/@TileMapLayer@${index}`).range);
    expect(layers[0]!.base).toBe(map.front.base);
    expect(map.front.size).toBe(layers.reduce((room, layer) => room + layer.size, 0));
    expect(paintAt(paint, 'Map/Child').own).toBe(map.front.base + map.front.size);
  });

  it('draws the layers of a TileMap that clips its children before its authored children', () => {
    const paint = paintOver(
      parsed(`[node name="Map" type="TileMap"]
clip_children = 2
layer_0/name = "a"
layer_1/name = "b"

[node name="Child" type="Node2D" parent="."]
`)
    );
    expect(inPaintOrder(paint)).toEqual(['Map/@TileMapLayer@0', 'Map/@TileMapLayer@1', 'Map/Child', 'Map']);
  });

  it('keeps every layer of a TileMap inside its front room when its run is too small for them', () => {
    // Three y-sorted layers each want a reserve for their rows, far more than a 64-value run holds.
    const scene = parsed(`[node name="Map" type="TileMap"]
layer_0/y_sort_enabled = true
layer_1/y_sort_enabled = true
layer_2/y_sort_enabled = true

[node name="Child" type="Node2D" parent="."]
`);
    const paint = runPass(
      canvasPaintPassFrom({ base: 0, size: 64 }),
      liveTreeOf(scene.nodes, contextOver(scene, {}))
    );
    const { front } = paintAt(paint, 'Map');
    for (const index of [0, 1, 2]) {
      const layer = paintAt(paint, `Map/@TileMapLayer@${index}`).range;
      expect(layer.base).toBeGreaterThanOrEqual(front.base);
      expect(layer.base + layer.size).toBeLessThanOrEqual(front.base + front.size);
    }
  });

  it('draws a Control back room after its whole subtree', () => {
    const paint = paintOver(
      parsed(`[node name="Scroll" type="ScrollContainer"]

[node name="Content" type="Control" parent="."]

[node name="Leaf" type="ColorRect" parent="Content"]
`)
    );
    const bars = new Map([['Scroll bars', paintAt(paint, 'Scroll').back.base]]);
    expect(inPaintOrder(paint, bars)).toEqual([
      'Scroll',
      'Scroll/Content',
      'Scroll/Content/Leaf',
      'Scroll bars',
    ]);
  });

  it('draws GraphEdit frames in reverse, then its connections layer, then the other children', () => {
    const paint = paintOver(
      parsed(`[node name="Graph" type="GraphEdit"]

[node name="FrameA" type="GraphFrame" parent="."]

[node name="Node" type="GraphNode" parent="."]

[node name="FrameB" type="GraphFrame" parent="."]
`)
    );
    const layer = new Map([['connections', paintAt(paint, 'Graph').layer]]);
    expect(inPaintOrder(paint, layer)).toEqual([
      'Graph',
      'Graph/FrameB',
      'Graph/FrameA',
      'connections',
      'Graph/Node',
    ]);
  });
});

describe('canvasPaintPass: canvases', () => {
  it('draws a Control authored last over an earlier Polygon2D sibling, in tree order', () => {
    const paint = paintOver(
      parsed(`[node name="Root" type="Node2D"]

[node name="Ball" type="Polygon2D" parent="."]

[node name="Background" type="ColorRect" parent="."]
`)
    );
    expect(inPaintOrder(paint)).toEqual(['Root', 'Root/Ball', 'Root/Background']);
  });

  it('draws a canvas item under a plain Node over a sibling authored after it', () => {
    // Its parent is no CanvasItem, so it parents at the canvas (`canvas_item.cpp:246-267`) and
    // draws at its pre-order rank among the roots, after the root it hangs under.
    const paint = paintOver(
      parsed(`[node name="Root" type="Node2D"]

[node name="Holder" type="Node" parent="."]

[node name="Detached" type="Polygon2D" parent="Holder"]

[node name="Ball" type="Polygon2D" parent="."]
`)
    );
    expect(paintAt(paint, 'Root/Holder/Detached').own).toBeGreaterThan(paintAt(paint, 'Root/Ball').own);
  });

  it("starts a SubViewport's children at the beginning of the sequence, in tree order", () => {
    const paint = paintOver(
      parsed(`[node name="Root" type="Node2D"]

[node name="Before" type="Polygon2D" parent="."]

[node name="View" type="SubViewport" parent="."]

[node name="Shape" type="Polygon2D" parent="View"]

[node name="Panel" type="ColorRect" parent="View"]
`)
    );
    const shape = paintAt(paint, 'Root/View/Shape');
    expect(shape.own).toBeLessThan(paintAt(paint, 'Root/Before').own);
    expect(shape.own).toBeLessThan(paintAt(paint, 'Root/View/Panel').own);
  });
});

describe('canvasPaintPass: instances', () => {
  const part = parsed(`[node name="Part" type="Node2D"]

[node name="Shape" type="Polygon2D" parent="."]
`);
  const host = parsed(`[ext_resource type="PackedScene" path="res://part.tscn" id="1"]

[node name="Root" type="Node2D"]

[node name="First" parent="." instance=ExtResource("1")]

[node name="Second" parent="." instance=ExtResource("1")]

[node name="Extra" type="Node2D" parent="Second"]

[node name="Over" type="Node2D" parent="."]
`);

  it('gives each instance of one sub-scene its own run, by live path', () => {
    const paint = paintOver(host, { 'res://part.tscn': part });
    expect(inPaintOrder(paint)).toEqual([
      'Root',
      'Root/First',
      'Root/First/Shape',
      'Root/Second',
      'Root/Second/Shape',
      'Root/Second/Extra',
      'Root/Over',
    ]);
  });

  it('keeps the paint of each view and each starting range when both draw the same external scene', () => {
    const other = parsed(`[ext_resource type="PackedScene" path="res://part.tscn" id="1"]
[node name="Root" type="Node2D"]
[node name="Before" type="Polygon2D" parent="."]
[node name="First" parent="." instance=ExtResource("1")]`);
    const scenes = { 'res://part.tscn': part };
    const path = 'Root/First/Shape';
    const before = paintAt(paintOver(host, scenes), path);
    expect(paintAt(paintOver(other, scenes), path).own).not.toBe(before.own);
    const pass = canvasPaintPassFrom({ base: 100, size: 1000 });
    runPass(pass, liveTreeOf(host.nodes, contextOver(host, scenes)));
    expect(paintAt(paintOver(host, scenes), path)).toBe(before);
  });

  it('starts the roots at the run it is given', () => {
    const start = { base: 1000, size: 100_000 };
    const paint = runPass(
      canvasPaintPassFrom(start),
      liveTreeOf(host.nodes, contextOver(host, { 'res://part.tscn': part }))
    );
    // The run's first value stays with what holds the roots, as a parent's own value does.
    expect(paintAt(paint, 'Root').range.base).toBe(start.base + 1);
  });
});
