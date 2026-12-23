import { describe, expect, it } from 'vitest';
import { solvedRects } from '../../../../r3f/controls/native/testing/solvedRects';

const FITTED_ICON = `right_icon = SubResource("Icon")
icon_expand_mode = 2`;

const FULL_RECT = `anchor_right = 1.0
anchor_bottom = 1.0
grow_horizontal = 2
grow_vertical = 2`;

const FULL_RECT_PRESET = `layout_mode = 1
anchors_preset = 15
${FULL_RECT}`;

/** The rect of a LineEdit named `Edit` in `parent`, in a scene of `ancestors`. */
function editRect(ancestors: string, parent: string, layout: string) {
  const rectOf = solvedRects(`${ancestors}
[node name="Edit" type="LineEdit" parent="${parent}"]
${layout}
${FITTED_ICON}
`);
  return rectOf(parent === '.' ? 'Root/Edit' : `Root/${parent}/Edit`);
}

const container = (type: string) => `[node name="Root" type="${type}"]
offset_right = 90.0
offset_bottom = 200.0
`;

// Each rect is `get_rect()` in Godot 4.6.3, once the scene has loaded.
describe('a LineEdit whose icon fits it, anchored to a Control that a Container sorts', () => {
  it('grows from no size where the Control has no minimum size', () => {
    const cell = `${container('HBoxContainer')}
[node name="Cell" type="Control" parent="."]
layout_mode = 2
size_flags_horizontal = 3
`;
    expect(editRect(cell, 'Cell', FULL_RECT_PRESET)).toEqual({ x: -16.75, y: 0, w: 123.5, h: 200 });
  });

  it('grows from the minimum size of the Control', () => {
    const cell = `${container('VBoxContainer')}
[node name="Cell" type="Panel" parent="."]
custom_minimum_size = Vector2(80, 60)
layout_mode = 2
size_flags_vertical = 3
`;
    expect(editRect(cell, 'Cell', FULL_RECT_PRESET)).toEqual({ x: -27.25, y: 0, w: 144.5, h: 200 });
  });

  it('grows from the size that each ancestor has before the outer Container sorts', () => {
    const cells = `${container('MarginContainer')}
[node name="Row" type="HBoxContainer" parent="."]
layout_mode = 2

[node name="Cell" type="Control" parent="Row"]
layout_mode = 2
size_flags_horizontal = 3
size_flags_vertical = 3

[node name="Panel" type="Panel" parent="Row/Cell"]
${FULL_RECT_PRESET}
`;
    expect(editRect(cells, 'Row/Cell/Panel', FULL_RECT_PRESET)).toEqual({
      x: -16.75,
      y: 0,
      w: 123.5,
      h: 200,
    });
  });

  it('grows from the whole parent where no ancestor is a Container', () => {
    expect(editRect(container('Control'), '.', FULL_RECT_PRESET)).toEqual({
      x: -89.25,
      y: -4,
      w: 268.5,
      h: 208,
    });
  });
});

const box = (type: string) => `[node name="Root" type="Control"]
offset_right = 400.0
offset_bottom = 300.0

[node name="Box" type="${type}" parent="."]
layout_mode = 0

[node name="Tall" type="Control" parent="Box"]
custom_minimum_size = Vector2(20, 100)
layout_mode = 2
`;

// The root of an instanced scene keeps its own anchors in the Container that holds it.
describe('a LineEdit whose icon fits it, with the anchors of an instance in a Container', () => {
  it.each([
    ['HBoxContainer', { x: 23.75, y: -0.25, w: 183.5, h: 123.5 }],
    ['PanelContainer', { x: 0, y: 0, w: 183.5, h: 123.5 }],
    ['HSplitContainer', { x: 31.75, y: 0, w: 184.5, h: 124 }],
    ['HFlowContainer', { x: -0.25, y: 104, w: 123.5, h: 63 }],
  ])('grows from the size a %s has before its children enter the tree', (type, rect) => {
    expect(editRect(box(type), 'Box', `layout_mode = 2\n${FULL_RECT}`)).toEqual(rect);
  });
});

describe('a LineEdit whose icon fits it, beside a Container that enters the tree after it', () => {
  it('grows from the bar of a TabContainer, which shows no page yet', () => {
    const tabs = `[node name="Root" type="Control"]
offset_right = 400.0
offset_bottom = 300.0

[node name="Row" type="VBoxContainer" parent="."]
layout_mode = 0

[node name="Tabs" type="TabContainer" parent="Row"]
layout_mode = 2

[node name="Page" type="Control" parent="Row/Tabs"]
custom_minimum_size = Vector2(20, 100)
layout_mode = 2
`;
    const rect = editRect(tabs, 'Row', `layout_mode = 2\n${FULL_RECT}`);
    expect(rect).toEqual({ x: -0.25, y: 135, w: 150.5, h: 90 });
  });
});

describe('a LineEdit whose icon fits it, which holds its minimum size before it enters the tree', () => {
  it.each([
    ['its layout mode resets it', 'layout_mode = 0', { x: 0, y: 0, w: 123.5, h: 63 }],
    ['its grow direction changes', 'grow_vertical = 2', { x: 0, y: -31.5, w: 123.5, h: 63 }],
  ])('where %s', (_name, layout, rect) => {
    expect(editRect(container('Control'), '.', layout)).toEqual(rect);
  });

  it('holds no size where no layout property is set', () => {
    expect(editRect(container('Control'), '.', '')).toEqual({ x: 0, y: 0, w: 115.5, h: 55 });
  });
});

// Godot holds each size in single precision, and the integer minimum size of a texture truncates it.
it('fits the icon to a height in single precision', () => {
  const box = `[node name="Root" type="CenterContainer"]
offset_right = 1152.0
offset_bottom = 648.0

[node name="Box" type="ColorRect" parent="."]
layout_mode = 2
`;
  const rectOf = solvedRects(`${box}
[node name="Edit" type="LineEdit" parent="Box"]
offset_right = 74.0
offset_bottom = 56.0
text = "some text"
right_icon = SubResource("Texture")
icon_expand_mode = 2
`);
  expect(rectOf('Root/Box/Edit')).toMatchObject({ x: 0, y: 0, w: 177.5 });
});
