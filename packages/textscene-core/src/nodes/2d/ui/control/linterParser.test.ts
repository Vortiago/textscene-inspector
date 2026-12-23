/**
 * Control base validators, which every Control subclass inherits through the
 * base-walk. Scalar props run through the accept/reject table. The `theme_override_*`
 * groups are asserted apart, because their diagnostic is keyed by the group name.
 */

import { describe, expect, it } from 'vitest';
import { validatorRegistry } from '../../../../linter/ValidatorRegistry';
import {
  node,
  scene,
  subResource,
  expectClean,
  expectDiagnostic,
  runPropertyValidation,
} from '../../../../linter/testing/testkit';
import './linterParser';
import { expectError } from '../../../../linter/testing/validatorCheck.js';

describe('Control Linter', () => {
  runPropertyValidation({ nodeType: 'Control' }, [
    {
      prop: 'visible',
      valid: ['true', 'false'],
      invalid: [{ value: 'maybe', contains: ['boolean'] }],
    },
    {
      prop: 'anchors_preset',
      valid: [-1, 0, 8, 15],
      invalid: [
        { value: 20, contains: ['between -1 and 15'] },
        { value: 'full', contains: ['must be a number'] },
      ],
    },
    {
      prop: 'offset_right',
      valid: [172.0, -8, 0],
      invalid: [{ value: 'abc', contains: ['must be a number'] }],
    },
    {
      prop: 'anchor_right',
      valid: [0, 0.5, 1.0],
      invalid: [{ value: 'x', contains: ['must be a number'] }],
    },
    {
      // control.cpp:861, ERR_FAIL_INDEX((int)p_direction, 3), enforced at both ends. The early
      // return (control.cpp:857) compares with data.h_grow, which holds only values that passed the guard.
      prop: 'grow_horizontal',
      valid: [0, 1, 2],
      invalid: [
        { value: 3, contains: ['between 0 and 2'], severity: 'error' },
        { value: -1, contains: ['between 0 and 2'], severity: 'error' },
        { value: 9, contains: ['between 0 and 2'] },
      ],
    },
    {
      // control.cpp:4275, PROPERTY_HINT_FLAGS "Fill:1,Expand:2,Shrink Center:4,Shrink End:8"
      // (control.h:80-83): 15 is the widest value, and 0 is SIZE_SHRINK_BEGIN (control.h:79).
      // set_h_size_flags (control.cpp:1845) has no mask, so bit 16 is kept: a warning.
      prop: 'size_flags_horizontal',
      valid: [0, 1, 3, 4, 8, 15],
      invalid: [
        { value: 16, contains: ["inspector's flag list"], severity: 'warning' },
        { value: -1, contains: ["inspector's flag list"], severity: 'warning' },
        { value: 'fill', contains: ['must be an integer'] },
      ],
    },
    {
      // control.cpp:4276 states the four bits of :4275. The filter at control.cpp:555-562 is
      // editor-only and reads the live parent. set_v_size_flags assigns at control.cpp:1859.
      prop: 'size_flags_vertical',
      valid: [0, 2, 15],
      invalid: [{ value: 16, contains: ["inspector's flag list"], severity: 'warning' }],
    },
    {
      prop: 'modulate',
      valid: ['Color(1, 1, 1, 1)', 'Color(0.5, 0.5, 0.5, 0.8)'],
      invalid: [{ value: 'Color(1, 1, 1)', contains: ['Color'] }],
    },
    {
      prop: 'z_index',
      // `CanvasItem::set_z_index` (canvas_item.cpp:666-673) ERR_FAIL_CONDs outside
      // CANVAS_ITEM_Z_MIN/MAX, so the setter refuses a value past the bound.
      valid: [0, -10, 4096, -4096],
      invalid: [
        { value: 1.5, contains: ['integer'] },
        { value: 5000, contains: ['4096'] },
      ],
    },
    {
      prop: 'show_behind_parent',
      valid: ['true', 'false'],
      invalid: [{ value: 'maybe', contains: ['boolean'] }],
    },
    {
      prop: 'light_mask',
      valid: [0, 1, 4294967295],
      invalid: [{ value: 'top', contains: ['must be a number'] }],
    },
    {
      prop: 'texture_filter',
      valid: [0, 1, 6],
      invalid: [{ value: 7, contains: ['0-6'] }],
    },
    {
      prop: 'texture_repeat',
      valid: [0, 1, 3],
      invalid: [{ value: 4, contains: ['0-3'] }],
    },
    {
      // control.cpp:4208 binds it PROPERTY_HINT_NONE, so no finite size is out of range.
      // set_custom_minimum_size returns before storing a size with a non-finite component
      // (control.cpp:1729-1732), which drops the whole write: the error tier.
      prop: 'custom_minimum_size',
      valid: ['Vector2(0, 0)', 'Vector2(120, 40)', 'Vector2(-8, 1e+06)'],
      invalid: [
        { value: 'Vector2(nan, 0)', contains: ['finite', 'Vector2(nan, 0)'], severity: 'error' },
        { value: 'Vector2(0, inf)', contains: ['finite'], severity: 'error' },
        { value: 'Vector2(-inf, inf_neg)', contains: ['finite'], severity: 'error' },
      ],
    },
  ]);

  // Registered on Control, so every Control leaf inherits the guard through the base walk.
  describe('custom_minimum_size finite guard on a Control leaf', () => {
    it('refuses a non-finite component on Button and Label as on Control', () => {
      for (const leaf of ['Button', 'Label']) {
        const validator = validatorRegistry.findValidator(leaf, 'custom_minimum_size');
        expect(validator, `${leaf} does not resolve custom_minimum_size`).toBe(
          validatorRegistry.findValidator('Control', 'custom_minimum_size')
        );
        expect(validator!('custom_minimum_size', 'Vector2(nan, 0)', 1)).toBeAtTier('error');
        expect(validator!('custom_minimum_size', 'Vector2(64, 32)', 1)).toBeNull();
      }
    });

    it('cites the setter guard as an enforced grounding', () => {
      expect(validatorRegistry.declarationFor('Control', 'custom_minimum_size')?.grounding).toEqual({
        kind: 'enforced',
        cite: 'control.cpp:1729',
      });
    });
  });

  describe('theme reference', () => {
    // Both ids are declared. An undeclared one is a dangling reference, another rule's report.
    it('accepts an ExtResource theme', () => {
      expectClean(
        scene(
          '[ext_resource type="Theme" path="res://ui.theme" id="1_theme"]',
          node('Control', { theme: 'ExtResource("1_theme")' })
        )
      );
    });

    it('accepts a SubResource theme (a scene-inline Theme)', () => {
      expectClean(
        scene('[sub_resource type="Theme" id="5"]', node('Control', { theme: 'SubResource("5")' }))
      );
    });

    it('rejects a non-reference theme value', () => {
      expectDiagnostic(scene(node('Control', { theme: 'res://theme.tres' })), {
        prop: 'theme',
      });
    });
  });

  describe('theme_type_variation', () => {
    it('accepts a StringName literal', () => {
      expectClean(scene(node('Control', { theme_type_variation: '&"title_panel"' })));
    });

    it('rejects an empty value', () => {
      // The file ends after the empty value, so the strict parser refuses it too: name the rule.
      expectDiagnostic(scene(node('Control', { theme_type_variation: '' })), {
        ruleName: 'format:theme_type_variation',
      });
    });
  });

  describe('theme_override wildcard groups', () => {
    it('accepts a well-formed theme_override_colors entry', () => {
      expectClean(scene(node('Control', { 'theme_override_colors/font_color': 'Color(1, 1, 1, 1)' })));
    });

    it('rejects a malformed theme_override_colors Color', () => {
      expectDiagnostic(scene(node('Control', { 'theme_override_colors/font_color': 'Color(1, 1, 1)' })), {
        prop: 'theme_override_colors',
        contains: ['Color'],
      });
    });

    it('accepts an integer theme_override_constants entry', () => {
      expectClean(scene(node('Control', { 'theme_override_constants/separation': 8 })));
    });

    it('rejects a non-numeric theme_override_constants entry', () => {
      expectDiagnostic(scene(node('Control', { 'theme_override_constants/separation': 'wide' })), {
        prop: 'theme_override_constants',
      });
    });

    it('accepts a SubResource theme_override_styles reference', () => {
      expectClean(
        scene(
          subResource('StyleBoxFlat', {}, 'StyleBoxFlat_1'),
          node('Control', { 'theme_override_styles/panel': 'SubResource("StyleBoxFlat_1")' })
        )
      );
    });

    it('rejects a non-reference theme_override_styles value', () => {
      expectDiagnostic(scene(node('Control', { 'theme_override_styles/panel': 'hello' })), {
        prop: 'theme_override_styles',
      });
    });
  });

  // A typo in a registration key, for example `anchor_lft`, disables that validator
  // without a sound, so each registered key gets a malformed value it must reject.
  describe('every registered Control property is validated', () => {
    const MALFORMED: ReadonlyArray<readonly [string, string]> = [
      ['theme', 'res://theme.tres'],
      ['theme_type_variation', '1'],
      ['self_modulate', 'Color(1, 1, 1)'],
      ['layout_mode', 'x'],
      ['anchor_left', 'x'],
      ['anchor_top', 'x'],
      ['anchor_bottom', 'x'],
      ['offset_left', 'abc'],
      ['offset_top', 'abc'],
      ['offset_bottom', 'abc'],
      ['grow_vertical', '9'],
      ['rotation', 'spin'],
      ['scale', 'Vector2(1)'],
      ['pivot_offset', 'Vector2(1)'],
      ['size_flags_vertical', 'fill'],
      ['size_flags_stretch_ratio', 'half'],
      ['custom_minimum_size', 'Vector2(1)'],
      ['mouse_filter', 'x'],
      ['focus_mode', 'x'],
      ['theme_override_font_sizes/font_size', 'big'],
      ['theme_override_fonts/font', 'notaref'],
      ['accessibility_name', 'unquoted'],
      ['accessibility_description', 'unquoted'],
      ['accessibility_live', 'x'],
      ['accessibility_controls_nodes', 'notanarray'],
      ['accessibility_described_by_nodes', 'notanarray'],
      ['accessibility_labeled_by_nodes', 'notanarray'],
      ['accessibility_flow_to_nodes', 'notanarray'],
      ['focus_neighbor_left', 'x'],
      ['focus_neighbor_top', 'x'],
      ['focus_neighbor_right', 'x'],
      ['focus_neighbor_bottom', 'x'],
      ['focus_next', 'x'],
      ['focus_previous', 'x'],
      ['focus_behavior_recursive', 'x'],
      ['mouse_behavior_recursive', 'x'],
      ['mouse_force_pass_scroll_events', 'maybe'],
      ['mouse_default_cursor_shape', 'x'],
      ['clip_contents', 'maybe'],
      ['localize_numeral_system', 'maybe'],
      ['layout_direction', 'x'],
      ['shortcut_context', 'x'],
      ['theme', 'notaref'],
      ['theme_type_variation', 'unquoted'],
      ['tooltip_auto_translate_mode', 'x'],
      ['tooltip_text', 'unquoted'],
    ];
    for (const [prop, value] of MALFORMED) {
      it(`rejects a malformed ${prop}`, () => {
        expectDiagnostic(scene(node('Control', { [prop]: value })), { prop: prop.split('/')[0]! });
      });
    }
  });

  // Bounded enums (ADR-0032): pin the last accepted constant and the first
  // rejected value, from the engine's count, not the label-list length.
  runPropertyValidation({ nodeType: 'Control' }, [
    {
      // control.cpp:1923, ERR_FAIL_INDEX(p_filter, 3), enforced at both ends. It comes
      // before the early return for an unchanged value.
      prop: 'mouse_filter',
      valid: [0, 2],
      invalid: [
        { value: 3, contains: ['0-2'], severity: 'error' },
        { value: -1, contains: ['0-2'], severity: 'error' },
      ],
    },
    {
      // control.cpp:2267, ERR_FAIL_INDEX((int)p_focus_mode, 4). FOCUS_ACCESSIBILITY=3 is
      // the last constant (control.h:65-70).
      prop: 'focus_mode',
      valid: [0, 3],
      invalid: [
        { value: 4, contains: ['0-3'], severity: 'error' },
        { value: -1, contains: ['0-3'], severity: 'error' },
      ],
    },
    {
      // control.cpp:878, ERR_FAIL_INDEX((int)p_direction, 3). The early return at control.cpp:874
      // compares with data.v_grow, which holds only values that passed the guard.
      prop: 'grow_vertical',
      valid: [0, 2],
      invalid: [
        { value: 3, contains: ['between 0 and 2'], severity: 'error' },
        { value: -1, contains: ['between 0 and 2'], severity: 'error' },
      ],
    },
    {
      // control.cpp:4312, 3 BIND_ENUM_CONSTANTs (display_server.cpp:1768-1770).
      // Hinted only: control.cpp:2191-2196 has no ERR_FAIL.
      prop: 'accessibility_live',
      valid: [0, 2],
      invalid: [{ value: 3, contains: ['0-2'] }],
    },
    {
      // control.cpp:2295, ERR_FAIL_INDEX(x, 3): enforced, so 3 is an error.
      prop: 'focus_behavior_recursive',
      valid: [0, 2],
      invalid: [{ value: 3, contains: ['0-2'] }],
    },
    {
      // control.cpp:1953, ERR_FAIL_INDEX(x, 3): enforced.
      prop: 'mouse_behavior_recursive',
      valid: [0, 2],
      invalid: [{ value: 3, contains: ['0-2'] }],
    },
    {
      // control.cpp:2877, ERR_FAIL_INDEX(x, CURSOR_MAX=17): enforced.
      prop: 'mouse_default_cursor_shape',
      valid: [0, 16],
      invalid: [{ value: 17, contains: ['0-16'] }],
    },
    {
      // control.cpp:3539, ERR_FAIL_INDEX(x, LAYOUT_DIRECTION_MAX=5): enforced.
      prop: 'layout_direction',
      valid: [0, 4],
      invalid: [{ value: 5, contains: ['0-4'] }],
    },
    {
      // control.cpp:3657-3660 has no ERR_FAIL, so hinted: Node::AutoTranslateMode has
      // 3 BIND_ENUM_CONSTANTs (node.cpp:4032-4034).
      prop: 'tooltip_auto_translate_mode',
      valid: [0, 2],
      invalid: [{ value: 3, contains: ['0-2'] }],
    },
  ]);

  describe('accessibility node-path arrays', () => {
    it('accepts the empty Array[NodePath]([]) — control.cpp:2203-2247, empty is legal', () => {
      expectClean(scene(node('Control', { accessibility_controls_nodes: 'Array[NodePath]([])' })));
    });

    it('accepts Array[NodePath]([NodePath("../A"), NodePath("../B")])', () => {
      expectClean(
        scene(
          node('Control', {
            accessibility_described_by_nodes: 'Array[NodePath]([NodePath("../A"), NodePath("../B")])',
          })
        )
      );
    });

    it('accepts the bare [NodePath("../A")] spelling — TypedArray(const Array&) coerces it on load (typed_array.h:43-46)', () => {
      expectClean(scene(node('Control', { accessibility_labeled_by_nodes: '[NodePath("../A")]' })));
    });

    it('accepts NodePath("") inside the array — an empty path is legal (variantParser.ts NODE_PATH_BODY)', () => {
      expectClean(scene(node('Control', { accessibility_flow_to_nodes: 'Array[NodePath]([NodePath("")])' })));
    });

    it('rejects a non-NodePath element', () => {
      expectDiagnostic(scene(node('Control', { accessibility_controls_nodes: 'Array[NodePath]([1, 2])' })), {
        prop: 'accessibility_controls_nodes',
      });
    });

    // `Array::assign` converts each untyped element with `can_convert_strict`
    // (array.cpp:252-266), and NODE_PATH converts from STRING (variant.cpp:746-752).
    it('accepts a bare string element, which assign() converts to a NodePath', () => {
      expectClean(scene(node('Control', { accessibility_labeled_by_nodes: '["../A", NodePath("../B")]' })));
    });

    // array.cpp:267-274: a typed source converts element by element when its type does.
    it('accepts an Array[String] wrapper, which assign() converts', () => {
      expectClean(scene(node('Control', { accessibility_flow_to_nodes: 'Array[String](["../A"])' })));
    });

    const nodePathArray = () => validatorRegistry.declarationFor('Control', 'accessibility_controls_nodes')!;

    // NIL, STRING_NAME and INT are no strict source for NODE_PATH, so assign()
    // fails (array.cpp:260-261) and the setter stores an empty array.
    it.each(['[null]', '[&"../A"]', '[1]'])('errors on the element %s, which assign() refuses', (value) => {
      const report = nodePathArray()('accessibility_controls_nodes', value, 1);
      expectError(report, 'array.cpp:260-261');
    });

    it('reads the elements of a wrapper class Godot does not know, which it leaves untyped', () => {
      const literal = 'Array[Nonexistent]([NodePath("a")])';
      expect(nodePathArray()('accessibility_controls_nodes', literal, 1)).toBeNull();
    });

    it('errors on a wrapper whose element type does not convert', () => {
      // array.cpp:275-277: "Cannot assign contents of Array[StringName] to Array[NodePath]".
      const report = nodePathArray()('accessibility_controls_nodes', 'Array[StringName]([])', 1);
      expectError(report, 'array.cpp:275-277');
    });

    it('cites both assign() refusals instead of claiming format-only', () => {
      expect(nodePathArray().grounding).toEqual({
        kind: 'enforced',
        cite: 'array.cpp:260-261, array.cpp:275-277',
      });
      expect(nodePathArray().formatOnly).toBeUndefined();
    });
  });

  describe('NodePath("") accepted for every NodePath-typed key', () => {
    const NODE_PATH_KEYS = [
      'focus_neighbor_left',
      'focus_neighbor_top',
      'focus_neighbor_right',
      'focus_neighbor_bottom',
      'focus_next',
      'focus_previous',
      'shortcut_context',
    ] as const;
    for (const prop of NODE_PATH_KEYS) {
      it(`accepts NodePath("") for ${prop}`, () => {
        expectClean(scene(node('Control', { [prop]: 'NodePath("")' })));
      });
    }
  });

  describe('theme (nullable resource slot)', () => {
    it('accepts a SubResource("id") theme', () => {
      expectClean(
        scene(subResource('Theme', {}, 'Theme_1'), node('Control', { theme: 'SubResource("Theme_1")' }))
      );
    });

    it('accepts the literal null — an instance override clearing an inherited theme writes this (control.cpp:2986-3009, variant_parser.cpp:2184-2187)', () => {
      expectClean(scene(node('Control', { theme: 'null' })));
    });

    it('rejects a bare word', () => {
      expectDiagnostic(scene(node('Control', { theme: 'hello' })), { prop: 'theme' });
    });
  });

  describe('theme_type_variation accepts the StringName spelling Godot writes', () => {
    it('accepts &"PanelVariation" — the getter returns StringName despite ADD_PROPERTY declaring STRING (control.cpp:3028, variant_parser.cpp:2147-2151)', () => {
      expectClean(scene(node('Control', { theme_type_variation: '&"PanelVariation"' })));
    });

    it('accepts a plain quoted string too', () => {
      expectClean(scene(node('Control', { theme_type_variation: '"PanelVariation"' })));
    });
  });
});
