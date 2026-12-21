/**
 * The canvas item pass: a tree in, and for each canvas item by live path its parent item and the
 * state it hands its children, as `RendererCanvasCull::_cull_canvas_item` folds it
 * (`renderer_canvas_cull.cpp:303-489`).
 */
import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../parser/TscnParser';
import type { TscnScene } from '../../parser/types';
import { liveTreeOf } from '../liveSceneTree';
import { contextOver, runPass } from '../liveSceneTree.testkit';
import { CHAIN_START, canvasItemPass, isCanvasItemCulled, type CanvasItemPassResult } from './canvasItemPass';
import '../nodes/index';
import '../controls/index';

function parsed(body: string): TscnScene {
  return new TscnParser().parse(`[gd_scene format=3]\n\n${body}`);
}

function passOver(main: TscnScene, scenes: Readonly<Record<string, TscnScene>> = {}) {
  return runPass(canvasItemPass, liveTreeOf(main.nodes, contextOver(main, scenes)));
}

function resultAt(results: ReadonlyMap<string, CanvasItemPassResult>, path: string): CanvasItemPassResult {
  const result = results.get(path);
  if (!result) throw new Error(`expected a canvas item at ${path}, got ${[...results.keys()].join(', ')}`);
  return result;
}

describe('canvasItemPass: visibility layers', () => {
  it('keeps distinct ancestor masks through y-sort and starts a new chain at top level', () => {
    const results = passOver(
      parsed(`[node name="Root" type="Node2D"]
y_sort_enabled = true

[node name="Middle" type="Control" parent="."]
visibility_layer = 2
y_sort_enabled = true

[node name="Child" type="GPUParticles2D" parent="Middle"]
visibility_layer = 2

[node name="Independent" type="GPUParticles2D" parent="Middle"]
top_level = true
visibility_layer = 4
`)
    );
    const layers = (path: string) => resultAt(results, path).inherited.visibilityLayers;
    expect(layers('Root/Middle')).toEqual([1, 2]);
    expect(layers('Root/Middle/Child')).toBe(layers('Root/Middle'));
    expect(layers('Root/Middle/Independent')).toEqual([4]);
  });
});

describe('canvasItemPass: modulate', () => {
  it('hands down the product of every modulate from the chain start, own included, never self_modulate', () => {
    const results = passOver(
      parsed(`[node name="Root" type="Node2D"]
modulate = Color(0.5, 1, 1, 0.5)

[node name="Mid" type="Node2D" parent="."]
modulate = Color(0.5, 0.25, 1, 1)
self_modulate = Color(0, 0, 0, 0)

[node name="Leaf" type="Polygon2D" parent="Mid"]
`)
    );
    expect(resultAt(results, 'Root/Mid').inherited.modulate).toEqual({ r: 0.25, g: 0.25, b: 1, a: 0.5 });
    expect(resultAt(results, 'Root/Mid/Leaf').parent).toBe('Root/Mid');
  });
});

describe('canvasItemPass: modulate cull', () => {
  function culledByPath(body: string): Record<string, boolean> {
    const results = passOver(parsed(body));
    return Object.fromEntries([...results].map(([path, result]) => [path, result.inherited.isCulled]));
  }

  it('culls an item whose modulate alpha falls under 0.007, and keeps one at 0.007', () => {
    const culled = culledByPath(`[node name="Root" type="Node2D"]

[node name="Faint" type="Polygon2D" parent="."]
modulate = Color(1, 1, 1, 0.006)

[node name="Shown" type="Polygon2D" parent="."]
modulate = Color(1, 1, 1, 0.007)
`);
    expect(culled).toEqual({ Root: false, 'Root/Faint': true, 'Root/Shown': false });
  });

  it('culls the product of the chain, though no one link falls under 0.007', () => {
    const culled = culledByPath(`[node name="Root" type="Node2D"]
modulate = Color(1, 1, 1, 0.05)

[node name="Leaf" type="Polygon2D" parent="."]
modulate = Color(1, 1, 1, 0.1)
`);
    expect(culled['Root/Leaf']).toBe(true);
  });

  it('keeps a child culled whose own modulate lifts the product back over 0.007', () => {
    const culled = culledByPath(`[node name="Root" type="Node2D"]
modulate = Color(1, 1, 1, 0.005)

[node name="Lifted" type="Polygon2D" parent="."]
modulate = Color(1, 1, 1, 2)
`);
    expect(culled['Root/Lifted']).toBe(true);
  });

  it('compares the alpha product in float, as a Color holds it', () => {
    const culled = culledByPath(`[node name="Root" type="Node2D"]

[node name="JustUnder" type="Polygon2D" parent="."]
modulate = Color(1, 1, 1, 0.00699999999)
`);
    expect(culled['Root/JustUnder']).toBe(false);
  });

  it('decides a y-sorted descendant on its own product, past a culled y-sorting item above it', () => {
    const culled = culledByPath(`[node name="Root" type="Node2D"]
y_sort_enabled = true

[node name="Faint" type="Node2D" parent="."]
y_sort_enabled = true
modulate = Color(1, 1, 1, 0.005)

[node name="Lifted" type="Polygon2D" parent="Faint"]
modulate = Color(1, 1, 1, 2)
`);
    expect(culled['Root/Faint/Lifted']).toBe(false);
  });

  it('culls every descendant of a culled item that starts a y-sort', () => {
    const culled = culledByPath(`[node name="Root" type="Node2D"]

[node name="Faint" type="Node2D" parent="."]
y_sort_enabled = true
modulate = Color(1, 1, 1, 0.005)

[node name="Lifted" type="Polygon2D" parent="Faint"]
modulate = Color(1, 1, 1, 2)
`);
    expect(culled['Root/Faint/Lifted']).toBe(true);
  });

  it('starts a top_level item uncut, as its chain starts at the canvas', () => {
    const culled = culledByPath(`[node name="Root" type="Node2D"]
modulate = Color(1, 1, 1, 0)

[node name="Top" type="Polygon2D" parent="."]
top_level = true
`);
    expect(culled['Root/Top']).toBe(false);
  });
});

describe('canvasItemPass: z_final', () => {
  it('adds a relative z to the parent, restarts at an absolute one, and clamps at 4096', () => {
    const results = passOver(
      parsed(`[node name="Root" type="Node2D"]
z_index = 3000

[node name="Over" type="Node2D" parent="."]
z_index = 3000

[node name="Absolute" type="Node2D" parent="Over"]
z_index = -2
z_as_relative = false

[node name="Relative" type="Node2D" parent="Over/Absolute"]
z_index = 5
`)
    );
    // `CLAMP(p_z + z_index, CANVAS_ITEM_Z_MIN, CANVAS_ITEM_Z_MAX)`, `renderer_canvas_cull.cpp:430-434`.
    expect(resultAt(results, 'Root/Over').inherited.zFinal).toBe(4096);
    expect(resultAt(results, 'Root/Over/Absolute').inherited.zFinal).toBe(-2);
    expect(resultAt(results, 'Root/Over/Absolute/Relative').inherited.zFinal).toBe(3);
  });
});

describe('canvasItemPass: material and sampler', () => {
  it('hands a use_parent_material chain of three the material of the item above it', () => {
    const main = parsed(`[sub_resource type="CanvasItemMaterial" id="Add"]
blend_mode = 1

[node name="Root" type="Node2D"]
material = SubResource("Add")

[node name="A" type="Node2D" parent="."]
use_parent_material = true

[node name="B" type="Node2D" parent="A"]
use_parent_material = true

[node name="C" type="Sprite2D" parent="A/B"]
use_parent_material = true
`);
    const results = passOver(main);
    const material = resultAt(results, 'Root/A/B/C').inherited.material;
    expect(material).toMatchObject({ kind: 'own', ref: 'SubResource("Add")' });
    expect(material.kind === 'own' && material.resources.internalResources).toBe(main.internalResources);
  });

  it('hands no material below an item that names none and does not take its parent’s', () => {
    const results = passOver(
      parsed(`[node name="Root" type="Node2D"]

[node name="Plain" type="Node2D" parent="."]
`)
    );
    expect(resultAt(results, 'Root/Plain').inherited.material).toEqual({ kind: 'none' });
  });

  it('lets a PARENT_NODE link in the middle of a sampler chain take its parent’s filter and repeat', () => {
    const results = passOver(
      parsed(`[node name="Root" type="Node2D"]
texture_filter = 1
texture_repeat = 2

[node name="Middle" type="Node2D" parent="."]

[node name="Own" type="Node2D" parent="Middle"]
texture_filter = 4
`)
    );
    expect(resultAt(results, 'Root/Middle').inherited.sampler).toEqual({ filter: 1, repeat: 2 });
    expect(resultAt(results, 'Root/Middle/Own').inherited.sampler).toEqual({ filter: 4, repeat: 2 });
  });
});

describe('canvasItemPass: where a chain starts', () => {
  const START = {
    modulate: { r: 0.2, g: 0.4, b: 0.9, a: 1 },
    zFinal: 0,
    material: { kind: 'none' },
    sampler: { filter: undefined, repeat: undefined },
  };
  const tinted = (child: string) =>
    parsed(`[node name="Root" type="Node2D"]
modulate = Color(0.5, 0.5, 0.5, 1)
z_index = 7
texture_filter = 1

${child}`);

  it('starts at an item whose parent is no CanvasItem', () => {
    const results = passOver(
      tinted(`[node name="Group" type="Node" parent="."]

[node name="Item" type="Node2D" parent="Group"]
modulate = Color(0.2, 0.4, 0.9, 1)
`)
    );
    expect(results.has('Root/Group')).toBe(false);
    expect(resultAt(results, 'Root/Group/Item')).toMatchObject({ parent: null, inherited: START });
  });

  it('starts at a top_level item, as `get_parent_item` returns null for it (`canvas_item.cpp:565-571`)', () => {
    const results = passOver(
      tinted(`[node name="Item" type="Node2D" parent="."]
top_level = true
modulate = Color(0.2, 0.4, 0.9, 1)
`)
    );
    expect(resultAt(results, 'Root/Item')).toMatchObject({ parent: null, inherited: START });
  });

  it('starts at a top_level Control', () => {
    const results = passOver(
      tinted(`[node name="Item" type="Control" parent="."]
top_level = true
modulate = Color(0.2, 0.4, 0.9, 1)
`)
    );
    expect(resultAt(results, 'Root/Item')).toMatchObject({ parent: null, inherited: START });
  });

  it('starts below a CanvasLayer, which enters its own canvas (`canvas_item.cpp:249-264`)', () => {
    const results = passOver(
      tinted(`[node name="Layer" type="CanvasLayer" parent="."]

[node name="Item" type="Node2D" parent="Layer"]
modulate = Color(0.2, 0.4, 0.9, 1)
`)
    );
    expect(resultAt(results, 'Root/Layer/Item')).toMatchObject({ parent: null, inherited: START });
  });
});

describe('canvasItemPass: Controls and instances', () => {
  it('links a Control below a Node2D below a Control, and folds the Control’s modulate and z', () => {
    const results = passOver(
      parsed(`[node name="Root" type="Control"]
modulate = Color(0.5, 1, 1, 1)
z_index = 2

[node name="Mid" type="Node2D" parent="."]
z_index = 1

[node name="Leaf" type="ColorRect" parent="Mid"]
`)
    );
    const leaf = resultAt(results, 'Root/Mid/Leaf');
    expect(leaf.parent).toBe('Root/Mid');
    expect(leaf.fields.local).toBeNull();
    expect(leaf.inherited).toMatchObject({ modulate: { r: 0.5, g: 1, b: 1, a: 1 }, zFinal: 3 });
  });

  it('keys each instance of one sub-scene by its own path, with its own instance root’s modulate', () => {
    const sub = parsed(`[node name="Body" type="Node2D"]

[node name="Leaf" type="Sprite2D" parent="."]
`);
    const main = new TscnParser().parse(`[gd_scene format=3]

[ext_resource type="PackedScene" path="res://body.tscn" id="1"]

[node name="Root" type="Node2D"]

[node name="Red" parent="." instance=ExtResource("1")]
modulate = Color(1, 0, 0, 1)

[node name="Blue" parent="." instance=ExtResource("1")]
modulate = Color(0, 0, 1, 1)
`);
    const results = passOver(main, { 'res://body.tscn': sub });
    expect(resultAt(results, 'Root/Red/Leaf').parent).toBe('Root/Red');
    expect(resultAt(results, 'Root/Red').inherited.modulate).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(resultAt(results, 'Root/Blue').inherited.modulate).toEqual({ r: 0, g: 0, b: 1, a: 1 });
  });

  it('reads the pose a RemoteTransform2D pushes into the item’s own transform', () => {
    const results = passOver(
      parsed(`[node name="Root" type="Node2D"]

[node name="Relay" type="RemoteTransform2D" parent="."]
position = Vector2(70, 80)
remote_path = NodePath("../Held")

[node name="Held" type="Node2D" parent="."]
`)
    );
    expect(resultAt(results, 'Root/Held').fields.local).toMatchObject({ tx: 70, ty: 80 });
  });
});

describe('canvasItemPass: visibility in the tree', () => {
  it('hides every item below a hidden one, a top_level item too', () => {
    const results = passOver(
      parsed(`[node name="Root" type="Node2D"]
visible = false

[node name="Child" type="Control" parent="."]

[node name="Detached" type="Node2D" parent="Child"]
top_level = true
`)
    );
    expect(resultAt(results, 'Root').parentVisibleInTree).toBe(true);
    expect(resultAt(results, 'Root/Child').parentVisibleInTree).toBe(false);
    expect(resultAt(results, 'Root/Child/Detached').parentVisibleInTree).toBe(false);
  });

  it('resets below a CanvasLayer to the layer’s own visible (`canvas_item.cpp:325-329`)', () => {
    const results = passOver(
      parsed(`[node name="Root" type="Node2D"]
visible = false

[node name="Shown" type="CanvasLayer" parent="."]

[node name="InShown" type="Node2D" parent="Shown"]

[node name="Hidden" type="CanvasLayer" parent="."]
visible = false

[node name="InHidden" type="Node2D" parent="Hidden"]
`)
    );
    expect(resultAt(results, 'Root/Shown/InShown').parentVisibleInTree).toBe(true);
    expect(resultAt(results, 'Root/Hidden/InHidden').parentVisibleInTree).toBe(false);
  });

  it('resets below any other node to true, so a Node2D below a hidden Node3D still shows', () => {
    const results = passOver(
      parsed(`[node name="Root" type="Node3D"]
visible = false

[node name="Item" type="Node2D" parent="."]
`)
    );
    expect(resultAt(results, 'Root/Item').parentVisibleInTree).toBe(true);
  });

  it('takes the visible a TabContainer writes onto its pages (`tab_container.cpp:377-399`)', () => {
    const results = passOver(
      parsed(`[node name="Tabs" type="TabContainer"]
current_tab = 1

[node name="First" type="Control" parent="."]

[node name="InFirst" type="Node2D" parent="First"]

[node name="Second" type="Control" parent="."]
visible = false

[node name="InSecond" type="Node2D" parent="Second"]
`)
    );
    expect(resultAt(results, 'Tabs/First/InFirst').parentVisibleInTree).toBe(false);
    expect(resultAt(results, 'Tabs/Second/InSecond').parentVisibleInTree).toBe(true);
  });
});

describe('canvasItemPass: clip owner', () => {
  const CLIPPING = 'clip_children = 1';

  it('names the nearest clipping item above, the item itself included', () => {
    const results = passOver(
      parsed(`[node name="Outer" type="Polygon2D"]
${CLIPPING}

[node name="Plain" type="Node2D" parent="."]

[node name="Inner" type="Polygon2D" parent="Plain"]
${CLIPPING}

[node name="Leaf" type="Polygon2D" parent="Plain/Inner"]
`)
    );
    expect(resultAt(results, 'Outer/Plain').inherited.clipOwner).toBe('Outer');
    expect(resultAt(results, 'Outer/Plain/Inner').inherited.clipOwner).toBe('Outer/Plain/Inner');
    expect(resultAt(results, 'Outer/Plain/Inner/Leaf').inherited.clipOwner).toBe('Outer/Plain/Inner');
  });

  it('skips a y-sorted owner, whose group holds no child (`renderer_canvas_cull.cpp:437-458`)', () => {
    const results = passOver(
      parsed(`[node name="Outer" type="Polygon2D"]
${CLIPPING}

[node name="Sorted" type="Polygon2D" parent="."]
${CLIPPING}
y_sort_enabled = true
`)
    );
    expect(resultAt(results, 'Outer/Sorted').inherited.clipOwner).toBe('Outer');
  });

  it('names none at a chain start, which draws outside every owner’s group', () => {
    const results = passOver(
      parsed(`[node name="Owner" type="Polygon2D"]
${CLIPPING}

[node name="Detached" type="Node2D" parent="."]
top_level = true
`)
    );
    expect(resultAt(results, 'Owner/Detached').inherited.clipOwner).toBeNull();
  });
});

describe('isCanvasItemCulled', () => {
  const alpha = (a: number) => ({ r: 1, g: 1, b: 1, a });

  it('culls an alpha under 0.007 at a chain start and keeps 0.007', () => {
    expect(isCanvasItemCulled(CHAIN_START, alpha(0.006))).toBe(true);
    expect(isCanvasItemCulled(CHAIN_START, alpha(0.007))).toBe(false);
  });

  it('culls any item below a culled one, whatever its own alpha', () => {
    expect(isCanvasItemCulled({ ...CHAIN_START, isCulled: true }, alpha(1))).toBe(true);
  });

  it('culls a NaN alpha nowhere, as a float compare with NaN is false', () => {
    expect(isCanvasItemCulled(CHAIN_START, alpha(NaN))).toBe(false);
  });
});
