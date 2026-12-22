import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { TscnParser } from '../../../parser/TscnParser';
import { useBuildSolveTree } from './buildSolveTree';
import { createSolveContext, solveControlTree } from './controlRectSolver';
import { nativeTheme } from './nativeTheme';
import { measureText } from './text/measurer';
import '../../nodes/index';
import '../index';

const VIEWPORT = { x: 0, y: 0, w: 1152, h: 648 };
const FOX = '"The quick brown fox jumps over a lazy dog and then rests here"';
const WIZARDS = '"Several wizards box with jolly extravagant liquor jugs and more words"';

/** The solved rect of each Control in a scene of `nodes`, by path. */
function solvedRects(nodes: string) {
  const scene = `[gd_scene format=3]

[sub_resource type="GradientTexture2D" id="Texture"]
width = 48
height = 32

${nodes}`;
  const { nodes: roots, internalResources } = new TscnParser().parse(scene);
  const { tree } = renderHook(() => useBuildSolveTree(roots, [], internalResources)).result.current;
  const solved = solveControlTree(tree, VIEWPORT, createSolveContext(nativeTheme(1), measureText));
  return (path: string) => solved.get(path)?.rect;
}

const chips = Array.from(
  { length: 6 },
  (_, i) => `[node name="Chip${i}" type="Control" parent="Child"]
custom_minimum_size = Vector2(30, 20)
layout_mode = 2`
).join('\n\n');

// Each rect is `get_rect()` in Godot 4.6.3, once the scene has loaded.
describe('a Control whose minimum size reads its own size, beside the AUTO bar that this size shows', () => {
  it.each([
    { type: 'Label', raw: `text = ${WIZARDS}\nautowrap_mode = 3`, h: 231 },
    { type: 'RichTextLabel', raw: `text = ${WIZARDS}\nfit_content = true`, h: 207 },
    { type: 'Button', raw: `text = ${FOX}\nautowrap_mode = 3`, h: 169 },
    { type: 'CheckBox', raw: `text = ${FOX}\nautowrap_mode = 3`, h: 284 },
    {
      type: 'OptionButton',
      raw: `autowrap_mode = 3\nfit_to_longest_item = false\nitem_count = 1\nselected = 0\npopup/item_0/text = ${FOX}`,
      h: 284,
    },
    { type: 'TextEdit', raw: `text = ${FOX}\nscroll_fit_content_height = true\nwrap_mode = 1`, h: 278 },
    { type: 'TextureRect', raw: 'texture = SubResource("Texture")\nexpand_mode = 5', h: 184 / 3 },
    {
      type: 'ItemList',
      raw: `auto_height = true\nmax_columns = 0\nitem_count = 6\n${[
        'one',
        'two',
        'three',
        'four',
        'five',
        'six',
      ]
        .map((text, i) => `item_${i}/text = "${text}"`)
        .join('\n')}`,
      h: 170,
    },
    { type: 'HFlowContainer', raw: `\n${chips}`, h: 68 },
  ])('$type takes the height it has at the narrower width', ({ type, raw, h }) => {
    const rectOf = solvedRects(`[node name="Scroll" type="ScrollContainer"]
offset_right = 100.0
offset_bottom = 40.0

[node name="Child" type="${type}" parent="."]
layout_mode = 2
size_flags_horizontal = 3
${raw}
`);
    const { h: solvedHeight, ...rest } = rectOf('Scroll/Child')!;
    expect(rest).toEqual({ x: 0, y: 0, w: 92 });
    expect(solvedHeight).toBeCloseTo(h, 4);
  });

  it('settles through a flow container that wraps again at the narrower width', () => {
    const rectOf = solvedRects(`[node name="Scroll" type="ScrollContainer"]
offset_right = 160.0
offset_bottom = 60.0

[node name="Flow" type="HFlowContainer" parent="."]
layout_mode = 2
size_flags_horizontal = 3

[node name="Panel" type="PanelContainer" parent="Flow"]
custom_minimum_size = Vector2(80, 0)
layout_mode = 2
size_flags_horizontal = 3

[node name="Text" type="Label" parent="Flow/Panel"]
layout_mode = 2
text = ${FOX}
autowrap_mode = 3

[node name="After" type="Control" parent="Flow"]
custom_minimum_size = Vector2(75, 30)
layout_mode = 2
`);
    expect(rectOf('Scroll/Flow')).toEqual({ x: 0, y: 0, w: 152, h: 135 });
    expect(rectOf('Scroll/Flow/Panel')).toEqual({ x: 0, y: 0, w: 152, h: 101 });
    expect(rectOf('Scroll/Flow/After')).toEqual({ x: 0, y: 105, w: 75, h: 30 });
  });

  it('gives a Label the width that the bar of the ScrollContainer beside it leaves', () => {
    const rectOf = solvedRects(`[node name="Box" type="HBoxContainer"]
offset_right = 200.0
offset_bottom = 60.0

[node name="Scroll" type="ScrollContainer" parent="."]
layout_mode = 2
horizontal_scroll_mode = 0

[node name="Text" type="Label" parent="Scroll"]
custom_minimum_size = Vector2(60, 0)
layout_mode = 2
text = ${FOX}
autowrap_mode = 3

[node name="Text2" type="Label" parent="."]
layout_mode = 2
size_flags_horizontal = 3
text = ${FOX}
autowrap_mode = 3
`);
    expect(rectOf('Box')).toEqual({ x: 0, y: 0, w: 200, h: 127 });
    expect(rectOf('Box/Text2')).toEqual({ x: 72, y: 0, w: 128, h: 127 });
  });

  it('keeps the minimum a LineEdit took at load, which no later size changes', () => {
    const rectOf = solvedRects(`[node name="Root" type="Control"]
offset_right = 160.0
offset_bottom = 200.0

[node name="Line" type="LineEdit" parent="."]
layout_mode = 1
anchors_preset = 10
anchor_right = 1.0
offset_bottom = 31.0
right_icon = SubResource("Texture")
icon_expand_mode = 2

[node name="Scroll" type="ScrollContainer" parent="."]
layout_mode = 0
offset_top = 100.0
offset_right = 100.0
offset_bottom = 140.0

[node name="Text" type="Label" parent="Scroll"]
layout_mode = 2
size_flags_horizontal = 3
text = ${WIZARDS}
autowrap_mode = 3
`);
    expect(rectOf('Root/Line')).toEqual({ x: 0, y: 0, w: 160, h: 63 });
    expect(rectOf('Root/Scroll/Text')).toEqual({ x: 0, y: 0, w: 92, h: 231 });
  });
});
