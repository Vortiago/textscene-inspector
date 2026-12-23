import { describe, expect, it } from 'vitest';
import { parseControl } from './parser';
import { heading } from '../../../../parser/testing/parserKit';

describe('parseControl', () => {
  it('parses anchors_preset and layout_mode', () => {
    const p = parseControl(heading('Control', { name: 'Bg' }), {
      anchors_preset: '15',
      layout_mode: '1',
    });
    expect(p.anchorsPreset).toBe(15);
    expect(p.layoutMode).toBe(1);
  });

  it('parses explicit anchors and offsets', () => {
    const p = parseControl(heading('Control', { name: 'P' }), {
      anchor_left: '1.0',
      offset_left: '-220',
      offset_top: '10',
    });
    expect(p.anchorLeft).toBe(1);
    expect(p.offsetLeft).toBe(-220);
    expect(p.offsetTop).toBe(10);
  });

  it('collects theme overrides into typed maps', () => {
    const p = parseControl(heading('Control', { name: 'L' }), {
      'theme_override_constants/separation': '6',
      'theme_override_font_sizes/font_size': '18',
      'theme_override_colors/font_color': 'Color(0.2, 0.18, 0.12, 1)',
      'theme_override_styles/panel': 'SubResource("StyleBoxFlat_1")',
      'theme_override_icons/checked': 'SubResource("GradientTexture2D_1")',
    });
    expect(p.themeOverrideConstants?.separation).toBe(6);
    expect(p.themeOverrideFontSizes?.font_size).toBe(18);
    expect(p.themeOverrideColors?.font_color?.r).toBeCloseTo(0.2, 5);
    expect(p.themeOverrideStyles?.panel).toBe('SubResource("StyleBoxFlat_1")');
    expect(p.themeOverrideIcons?.checked).toBe('SubResource("GradientTexture2D_1")');
  });

  describe('theme reference + type variation', () => {
    it('parses a present theme ExtResource ref', () => {
      const p = parseControl(heading('Control', { name: 'Root' }), {
        theme: 'ExtResource("1_theme")',
      });
      expect(p.theme).toBe('ExtResource("1_theme")');
    });

    it('leaves theme undefined when absent', () => {
      const p = parseControl(heading('Control', { name: 'Plain' }), {});
      expect(p.theme).toBeUndefined();
    });

    it('parses a SubResource theme ref (a scene-inline Theme)', () => {
      const p = parseControl(heading('Control', { name: 'Root' }), {
        theme: 'SubResource("5")',
      });
      expect(p.theme).toBe('SubResource("5")');
    });

    it('treats a malformed theme value as an opaque raw string (resolved downstream)', () => {
      const p = parseControl(heading('Control', { name: 'Bad' }), { theme: 'not-a-ref' });
      expect(p.theme).toBe('not-a-ref');
    });

    it('strips the StringName sigil and quotes from theme_type_variation', () => {
      const p = parseControl(heading('Control', { name: 'Title' }), {
        theme_type_variation: '&"title_panel"',
      });
      expect(p.themeTypeVariation).toBe('title_panel');
    });

    it('leaves themeTypeVariation undefined when absent', () => {
      const p = parseControl(heading('Control', { name: 'Plain' }), {});
      expect(p.themeTypeVariation).toBeUndefined();
    });
  });

  it('collects theme_override_fonts into a raw-ref map', () => {
    const p = parseControl(heading('Control', { name: 'L' }), {
      'theme_override_fonts/font': 'ExtResource("2_font")',
      'theme_override_fonts/bold_font': 'SubResource("3")',
    });
    expect(p.themeOverrideFonts?.font).toBe('ExtResource("2_font")');
    expect(p.themeOverrideFonts?.bold_font).toBe('SubResource("3")');
  });

  it('parses custom_minimum_size and size flags', () => {
    const p = parseControl(heading('Control', { name: 'B' }), {
      custom_minimum_size: 'Vector2(120, 40)',
      size_flags_horizontal: '3',
    });
    expect(p.customMinimumSize).toEqual({ x: 120, y: 40 });
    expect(p.sizeFlagsHorizontal).toBe(3);
  });

  it('captures visibility', () => {
    const p = parseControl(heading('Control', { name: 'C' }), { visible: 'false' });
    expect(p.visible).toBe(false);
  });

  describe('CanvasItem draw-order + sampler properties', () => {
    it('parses top_level, which makes the Control a canvas root', () => {
      // `Control`'s own `NOTIFICATION_ENTER_CANVAS` climb stops at
      // `!node->is_set_as_top_level()` (control.cpp:3876), so the flag decides
      // whether the Control anchors against an ancestor or the viewport.
      expect(parseControl(heading('Control', { name: 'C' }), { top_level: 'true' }).topLevel).toBe(true);
      expect(parseControl(heading('Control', { name: 'C' }), {}).topLevel).toBe(false);
    });

    it('parses explicit z_index, show_behind_parent, light_mask, texture_filter, texture_repeat', () => {
      const p = parseControl(heading('Control', { name: 'Badge' }), {
        z_index: '3',
        show_behind_parent: 'true',
        light_mask: '3',
        texture_filter: '2',
        texture_repeat: '1',
      });
      expect(p.zIndex).toBe(3);
      expect(p.showBehindParent).toBe(true);
      expect(p.lightMask).toBe(3);
      expect(p.textureFilter).toBe(2);
      expect(p.textureRepeat).toBe(1);
    });

    it.each([
      ['z_index', 'zIndex', '4096', 4096, ['4097', '-4097']],
      ['texture_filter', 'textureFilter', '6', 6, ['7', '-1']],
      ['texture_repeat', 'textureRepeat', '3', 3, ['4', '-1']],
      ['layout_direction', 'layoutDirection', '4', 4, ['5', '-1']],
      ['grow_horizontal', 'growHorizontal', '2', 2, ['3', '-1']],
      ['grow_vertical', 'growVertical', '2.9', 2, ['3', '-1']],
    ] as const)(
      'keeps the default of %s for a value its setter refuses',
      (property, field, last, held, refused) => {
        const read = (properties: Record<string, string>) =>
          parseControl(heading('Control', { name: 'C' }), properties)[field];

        expect(read({ [property]: last })).toBe(held);
        expect(refused.map((value) => read({ [property]: value }))).toEqual([read({}), read({})]);
      }
    );

    it('parses z_as_relative, a CanvasItem property every Control has (scene/main/canvas_item.cpp:1482)', () => {
      expect(parseControl(heading('Control', { name: 'Abs' }), { z_as_relative: 'false' }).zAsRelative).toBe(
        false
      );
      expect(parseControl(heading('Control', { name: 'Rel' }), {}).zAsRelative).toBe(true);
    });

    it('parses y_sort_enabled, a CanvasItem property every Control has (scene/main/canvas_item.cpp:706)', () => {
      expect(
        parseControl(heading('Control', { name: 'Sorted' }), { y_sort_enabled: 'true' }).ySortEnabled
      ).toBe(true);
      expect(parseControl(heading('Control', { name: 'Plain' }), {}).ySortEnabled).toBe(false);
    });

    it('keeps the material reference and use_parent_material for the walker to resolve', () => {
      const p = parseControl(heading('Control', { name: 'Lit' }), {
        material: 'SubResource("CanvasItemMaterial_a")',
        use_parent_material: 'true',
      });
      expect(p.materialPath).toBe('SubResource("CanvasItemMaterial_a")');
      expect(p.useParentMaterial).toBe(true);
    });

    it('defaults to Godot values when absent (scene/main/canvas_item.h:98,101,113,123-124)', () => {
      const p = parseControl(heading('Control', { name: 'Plain' }), {});
      // z_index (canvas_item.h:101): `int z_index = 0;`
      expect(p.zIndex).toBe(0);
      // show_behind_parent (canvas_item.h:113): `bool behind = false;`
      expect(p.showBehindParent).toBe(false);
      // light_mask (canvas_item.h:98): `int light_mask = 1;`
      expect(p.lightMask).toBe(1);
      // texture_filter (canvas_item.h:123): `TextureFilter texture_filter = TEXTURE_FILTER_PARENT_NODE;` (0)
      expect(p.textureFilter).toBe(0);
      // texture_repeat (canvas_item.h:124): `TextureRepeat texture_repeat = TEXTURE_REPEAT_PARENT_NODE;` (0)
      expect(p.textureRepeat).toBe(0);
      expect(p.materialPath).toBeUndefined();
      expect(p.useParentMaterial).toBe(false);
    });
  });
});

describe('parseControl — layout_direction', () => {
  it('reads each LayoutDirection value', () => {
    // `Control::LayoutDirection` (`scene/gui/control.h:155-160`).
    for (const value of [0, 1, 2, 3, 4]) {
      const p = parseControl(heading('Control', { name: 'C' }), {
        layout_direction: String(value),
      });
      expect(p.layoutDirection).toBe(value);
    }
  });

  it('defaults to INHERITED when the scene says nothing', () => {
    // `LayoutDirection layout_dir = LAYOUT_DIRECTION_INHERITED;` (`control.h:289`).
    expect(parseControl(heading('Control', { name: 'C' }), {}).layoutDirection).toBe(0);
  });

  it('truncates a float literal the way the INT slot does', () => {
    // `_to_int` runs before the setter (`core/variant/variant.h:360-377`), so
    // `set_layout_direction` never sees the fraction.
    expect(parseControl(heading('Control', { name: 'C' }), { layout_direction: '2.9' }).layoutDirection).toBe(
      2
    );
  });
});
