import { describe, expect, it } from 'vitest';
import { solvedRects } from './testing/solvedRects';

const FOX = '"The quick brown fox jumps over a lazy dog and then rests here"';
const WIZARDS = '"Several wizards box with jolly extravagant liquor jugs and more words"';

const CROWD = '"brown here jumps over several several jumps"';

/** The rect of a `type` that fills a ScrollContainer of `size`. */
function rectInScroll({ type, raw, size: [w, h] }: { type: string; raw: string; size: number[] }) {
  return solvedRects(`[node name="Scroll" type="ScrollContainer"]
offset_right = ${w}.0
offset_bottom = ${h}.0

[node name="Child" type="${type}" parent="."]
layout_mode = 2
size_flags_horizontal = 3
${raw}
`)('Scroll/Child')!;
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
    const { h: solvedHeight, ...rest } = rectInScroll({ type, raw, size: [100, 40] });
    expect(rest).toEqual({ x: 0, y: 0, w: 92 });
    expect(solvedHeight).toBeCloseTo(h, 4);
  });

  it.each([
    { type: 'Label', raw: `text = ${FOX}\nautowrap_mode = 3`, size: [136, 116], h: 127 },
    { type: 'RichTextLabel', raw: `text = ${FOX}\nfit_content = true`, size: [136, 108], h: 115 },
    {
      type: 'TextEdit',
      raw: `text = ${CROWD}\ncustom_minimum_size = Vector2(41, 0)\nscroll_fit_content_height = true\nwrap_mode = 1`,
      size: [115, 156],
      h: 197,
    },
  ])('$type keeps the bar of the narrow size it loads with, where it also fits without', (scene) => {
    expect(rectInScroll(scene)).toEqual({ x: 0, y: 0, w: scene.size[0]! - 8, h: scene.h });
  });

  it('Button keeps no bar where it also fits without, as it measures after the load', () => {
    const raw = `text = "several jumps fox jumps several wizards here quick fox here"\nautowrap_mode = 2`;
    expect(rectInScroll({ type: 'Button', raw, size: [126, 141] })).toEqual({ x: 0, y: 0, w: 126, h: 123 });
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

describe('a ScrollContainer without a horizontal bar, beside a Control that wraps', () => {
  /** The rects of a ScrollContainer that holds a Control of `tall`, and of a `type` that takes the rest. */
  function rectsInRow({
    type,
    raw,
    size,
    tall,
    beside = '',
  }: {
    type: string;
    raw: string;
    size: number[];
    tall: number[];
    beside?: string;
  }) {
    const rectOf = solvedRects(`[node name="Row" type="HBoxContainer"]
offset_right = ${size[0]}.0
offset_bottom = ${size[1]}.0

[node name="Scroll" type="ScrollContainer" parent="."]
layout_mode = 2
horizontal_scroll_mode = 0

[node name="Tall" type="Control" parent="Scroll"]
custom_minimum_size = Vector2(${tall.join(', ')})
layout_mode = 2

[node name="Text" type="${type}" parent="."]
layout_mode = 2
size_flags_horizontal = 3
${raw}
${beside}`);
    return { scroll: rectOf('Row/Scroll'), text: rectOf('Row/Text') };
  }

  it.each([
    {
      type: 'Label',
      raw: 'text = "box wizards and lazy then jumps"\nautowrap_mode = 3',
      size: [149, 119],
      tall: [36, 189],
      text: { x: 40, y: 22, w: 109, h: 75 },
    },
    {
      type: 'CheckBox',
      raw: 'text = "a here wizards then several dog box wizards over several rests"\nautowrap_mode = 3',
      size: [133, 55],
      tall: [23, 66],
      text: { x: 27, y: 0, w: 106, h: 215 },
    },
    {
      type: 'TextEdit',
      raw: 'text = "fox box jumps a lazy dog several here over box lazy over jolly and"\nwrap_mode = 1\nscroll_fit_content_height = true',
      size: [101, 131],
      tall: [43, 198],
      text: { x: 47, y: 0, w: 54, h: 494 },
    },
  ])('leaves its bar no room where the $type has the same height beside it', ({ text, ...scene }) => {
    const rects = rectsInRow(scene);
    expect(rects.text).toEqual(text);
    expect(rects.scroll?.w).toBe(scene.tall[0]);
  });

  it.each([
    { type: 'TextureRect', raw: 'visible = false\ntexture = SubResource("Icon")', width: 149 },
    { type: 'TextureRect', raw: 'texture = SubResource("Icon")', width: 169 },
    { type: 'TextEdit', raw: 'custom_minimum_size = Vector2(20, 0)', width: 173 },
    { type: 'CodeEdit', raw: 'custom_minimum_size = Vector2(20, 0)', width: 173 },
    { type: 'ItemList', raw: 'custom_minimum_size = Vector2(20, 0)', width: 173 },
    { type: 'HFlowContainer', raw: '', width: 153 },
  ])('leaves its bar no room beside a $type of one minimum size too ($raw)', ({ type, raw, width }) => {
    const rects = rectsInRow({
      type: 'Label',
      raw: 'text = "box wizards and lazy then jumps"\nautowrap_mode = 3',
      size: [width, 119],
      tall: [36, 189],
      beside: `\n[node name="Other" type="${type}" parent="."]\nlayout_mode = 2\n${raw}\n`,
    });
    expect(rects.text).toEqual({ x: 40, y: 22, w: 109, h: 75 });
    expect(rects.scroll?.w).toBe(36);
  });

  it.each([
    {
      name: 'a Button that wraps in the same sort',
      size: [235, 180],
      tall: [43, 221],
      type: 'Label',
      raw: 'text = "jolly and lazy quick fox jugs box jolly over a"\nautowrap_mode = 1',
      beside: `[node name="Other" type="Button" parent="."]
layout_mode = 2
text = "lazy box lazy over here jugs and box jugs"
autowrap_mode = 2`,
      scrollWidth: 43,
    },
    {
      name: 'an HFlowContainer whose lines the first sort makes',
      size: [236, 91],
      tall: [18, 96],
      type: 'RichTextLabel',
      raw: 'fit_content = true\ntext = "brown then fox lazy rests several several rests"',
      beside: `[node name="Other" type="HFlowContainer" parent="."]
layout_mode = 2

[node name="Child" type="Control" parent="Other"]
custom_minimum_size = Vector2(99, 38)
layout_mode = 2`,
      scrollWidth: 26,
    },
    {
      name: 'a VBoxContainer whose ItemList the first sort makes taller',
      size: [209, 108],
      tall: [28, 192],
      type: 'RichTextLabel',
      raw: 'fit_content = true\ntext = "a the box rests here the jolly several jumps and jugs several brown dog a lazy"',
      beside: `[node name="Other" type="VBoxContainer" parent="."]
layout_mode = 2

[node name="List" type="ItemList" parent="Other"]
custom_minimum_size = Vector2(5, 0)
layout_mode = 2
auto_height = true
max_columns = 0
item_count = 4
item_0/text = "quick"
item_1/text = "box"
item_2/text = "rests"
item_3/text = "and"`,
      scrollWidth: 36,
    },
    {
      name: 'a ScrollContainer that the first sort makes wider, with no bar at either size',
      size: [260, 85],
      tall: [44, 171],
      type: 'RichTextLabel',
      raw: 'fit_content = true\ntext = "with and several rests jolly"',
      beside: `[node name="Other" type="ScrollContainer" parent="."]
layout_mode = 2
size_flags_horizontal = 3
horizontal_scroll_mode = 0

[node name="Child" type="Control" parent="Other"]
custom_minimum_size = Vector2(15, 50)
layout_mode = 2`,
      scrollWidth: 44,
    },
    {
      name: 'a ScrollContainer that the first sort makes wider, with a bar at the last size alone',
      size: [213, 83],
      tall: [35, 158],
      type: 'RichTextLabel',
      raw: 'fit_content = true\ntext = "the over jumps box lazy a over lazy lazy with"',
      beside: `[node name="Other" type="ScrollContainer" parent="."]
layout_mode = 2
size_flags_horizontal = 3
size_flags_vertical = 3
horizontal_scroll_mode = 0

[node name="Child" type="Control" parent="Other"]
custom_minimum_size = Vector2(27, 129)
layout_mode = 2`,
      scrollWidth: 43,
    },
  ])('is $scrollWidth px wide beside $name', ({ scrollWidth, beside, ...scene }) => {
    expect(rectsInRow({ ...scene, beside: `\n${beside}\n` }).scroll?.w).toBe(scrollWidth);
  });

  it('leaves its bar room where the Label then wraps to another height', () => {
    const raw = 'text = "box rests box jolly lazy jolly then and jugs box here box a a"\nautowrap_mode = 1';
    const rects = rectsInRow({ type: 'Label', raw, size: [172, 103], tall: [12, 236] });
    expect(rects.text).toEqual({ x: 24, y: 1, w: 148, h: 101 });
    expect(rects.scroll?.w).toBe(20);
  });
});

// `control.cpp:1669`
describe('a TextureRect with a Fit expand mode alone in a Container', () => {
  const alone = (container: string) =>
    solvedRects(`[node name="Box" type="${container}"]
offset_right = 214.0
offset_bottom = 185.0

[node name="Fit" type="TextureRect" parent="."]
offset_right = 11.0
offset_bottom = 33.0
layout_mode = 2
size_flags_horizontal = 8
texture = SubResource("Texture")
expand_mode = 2
`)('Box/Fit');

  it('keeps the width of the height it loads with in a VBoxContainer, which sorts once', () => {
    expect(alone('VBoxContainer')).toEqual({ x: 181, y: 0, w: 33, h: 0 });
  });

  it('takes the width of the height it has in a ScrollContainer, which sorts twice', () => {
    expect(alone('ScrollContainer')).toMatchObject({ w: 0, h: 0 });
  });
});

it('gives a Container the width that its Fit TextureRect takes in the first sort', () => {
  const rects = solvedRects(`[node name="Outer" type="HBoxContainer"]
offset_right = 310.0
offset_bottom = 125.0

[node name="Inner" type="HBoxContainer" parent="."]
layout_mode = 2

[node name="Fit" type="TextureRect" parent="Inner"]
layout_mode = 2
texture = SubResource("Texture")
expand_mode = 3
`);
  expect(rects('Outer/Inner')).toEqual({ x: 0, y: 0, w: 187, h: 125 });
});

describe('a TextureRect with a Fit expand mode in a flow container', () => {
  const flowOf = (width: number) =>
    solvedRects(`[node name="Flow" type="HFlowContainer"]
offset_right = ${width}.0
offset_bottom = 100.0

[node name="Before" type="Control" parent="."]
custom_minimum_size = Vector2(30, 20)
layout_mode = 2

[node name="Fit" type="TextureRect" parent="."]
layout_mode = 2
texture = SubResource("Texture")
expand_mode = 2

[node name="After" type="Control" parent="."]
custom_minimum_size = Vector2(64, 36)
layout_mode = 2
`);

  it('has no size on one of several lines, as it keeps the size it loads with', () => {
    const rectOf = flowOf(90);
    expect(rectOf('Flow/Fit')).toEqual({ x: 34, y: 0, w: 0, h: 0 });
    expect(rectOf('Flow/After')).toEqual({ x: 0, y: 24, w: 64, h: 36 });
  });

  it.each([
    { flow: 'HFlowContainer', mode: 2, picture: [34, 0, 40, 40], last: [0, 34], size: [90, 98] },
    { flow: 'HFlowContainer', mode: 3, picture: [0, 34, 60, 40], last: [0, 38], size: [90, 102] },
    { flow: 'HFlowContainer', mode: 4, picture: [34, 0, 40, 40], last: [0, 44], size: [90, 108] },
    { flow: 'HFlowContainer', mode: 5, picture: [34, 0, 40, 40], last: [0, 34], size: [90, 98] },
    { flow: 'VFlowContainer', mode: 2, picture: [0, 34, 40, 40], last: [44, 0], size: [108, 90] },
    { flow: 'VFlowContainer', mode: 3, picture: [0, 34, 60, 40], last: [64, 0], size: [128, 90] },
    { flow: 'VFlowContainer', mode: 4, picture: [0, 34, 40, 40], last: [34, 0], size: [98, 90] },
    { flow: 'VFlowContainer', mode: 5, picture: [0, 34, 40, 40], last: [34, 0], size: [98, 90] },
  ])('keeps the size that the scene gives it, in a $flow with mode $mode', ({ flow, mode, ...expected }) => {
    const rectOf = solvedRects(`[node name="Flow" type="${flow}"]
offset_right = 90.0
offset_bottom = 90.0

[node name="First" type="Control" parent="."]
custom_minimum_size = Vector2(30, 30)
layout_mode = 2

[node name="Picture" type="TextureRect" parent="."]
offset_right = 40.0
offset_bottom = 40.0
layout_mode = 2
texture = SubResource("Texture")
expand_mode = ${mode}

[node name="Last" type="Control" parent="."]
custom_minimum_size = Vector2(64, 64)
layout_mode = 2
`);
    const { x, y, w, h } = rectOf('Flow/Picture')!;
    expect([x, y, w, h]).toEqual(expected.picture);
    expect([rectOf('Flow/Last')!.x, rectOf('Flow/Last')!.y]).toEqual(expected.last);
    expect([rectOf('Flow')!.w, rectOf('Flow')!.h]).toEqual(expected.size);
  });

  it('is as wide as the line is high where there is one line', () => {
    const rectOf = flowOf(200);
    expect(rectOf('Flow/Fit')).toEqual({ x: 34, y: 0, w: 36, h: 36 });
    expect(rectOf('Flow/After')).toEqual({ x: 74, y: 0, w: 64, h: 36 });
  });
});

// `tab_container.cpp:381`
describe('a TabContainer that is hidden, which shows its own page once the scene has loaded', () => {
  const PAGE = 'custom_minimum_size = Vector2(200, 100)\nlayout_mode = 2';

  it.each(['', 'visible = false\n'])(
    'counts that page for an outer one that reads its hidden tabs (%j)',
    (visible) => {
      const rectOf = solvedRects(`[node name="Row" type="HBoxContainer"]
offset_right = 400.0
offset_bottom = 60.0

[node name="Tabs" type="TabContainer" parent="."]
layout_mode = 2
use_hidden_tabs_for_min_size = true

[node name="A" type="Control" parent="Tabs"]
layout_mode = 2

[node name="B" type="TabContainer" parent="Tabs"]
${visible}layout_mode = 2

[node name="Page" type="Control" parent="Tabs/B"]
${PAGE}
`);
      expect(rectOf('Row/Tabs')).toEqual({ x: 0, y: 0, w: 200, h: 162 });
      expect(rectOf('Row/Tabs/B')).toEqual({ x: 0, y: 0, w: 200, h: 131 });
    }
  );

  it('counts that page through a Container on the hidden tab', () => {
    const rectOf = solvedRects(`[node name="Row" type="HBoxContainer"]
offset_right = 400.0
offset_bottom = 60.0

[node name="Tabs" type="TabContainer" parent="."]
layout_mode = 2
use_hidden_tabs_for_min_size = true

[node name="A" type="Control" parent="Tabs"]
layout_mode = 2

[node name="Box" type="VBoxContainer" parent="Tabs"]
visible = false
layout_mode = 2

[node name="B" type="TabContainer" parent="Tabs/Box"]
layout_mode = 2

[node name="Page" type="Control" parent="Tabs/Box/B"]
${PAGE}
`);
    expect(rectOf('Row/Tabs')).toEqual({ x: 0, y: 0, w: 200, h: 162 });
  });

  it('counts no page in a Container that skips it', () => {
    const rectOf = solvedRects(`[node name="Row" type="HBoxContainer"]
offset_right = 400.0
offset_bottom = 60.0

[node name="B" type="TabContainer" parent="."]
visible = false
layout_mode = 2

[node name="Page" type="Control" parent="B"]
${PAGE}
`);
    expect(rectOf('Row/B')).toMatchObject({ h: 31 });
  });
});
