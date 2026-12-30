/**
 * `resolveControlLayout`'s anchors, offsets and grow direction against the case lists of
 * `set_anchors_preset` (`scene/gui/control.cpp:1114-1229`) and
 * `set_grow_direction_preset` (`:1373-1428`). The tests restate those lists, not
 * the implementation's records, so a transcription typo fails here.
 */
import { describe, expect, it } from 'vitest';
import type { ControlProperties } from '../../nodes/2d/ui/control/types';
import { anchoredRect, appliedPreset, resolveControlLayout } from './controlAnchors';
import { controlProps } from '../../nodes/2d/ui/control/testing/controlProps';

const BEGIN = 0;
const END = 1;
const BOTH = 2;

/** `LAYOUT_MODE_ANCHORS` and `LAYOUT_MODE_UNCONTROLLED` (`control.h:147-152`), the two `_set_anchors_layout_preset` does not bail on (`control.cpp:991-993`). */
const GATED_IN = [1, 3];

function props(p: Partial<ControlProperties>): ControlProperties {
  return controlProps({ name: 'N', ...p });
}

const NO_MINIMUM = () => ({ x: 0, y: 0 });

/**
 * The layout with no reliable file order, as for a hand-built node or a merged instance root
 * (`resources/mergeInstanceRoot.ts`, ADR-0035): the editor's save order.
 */
function saveOrderLayout(p: ControlProperties, presetTimeMinimumSize = NO_MINIMUM) {
  return resolveControlLayout(p, undefined, presetTimeMinimumSize);
}

function anchorsOf(p: ControlProperties): [number, number, number, number] {
  return saveOrderLayout(p).anchors;
}

function offsetsOf(
  p: ControlProperties,
  presetTimeMinimumSize: () => { x: number; y: number }
): [number, number, number, number] {
  return saveOrderLayout(p, presetTimeMinimumSize).offsets;
}

function growOf(p: ControlProperties): [number, number] {
  const { growHorizontal, growVertical } = saveOrderLayout(p);
  return [growHorizontal, growVertical];
}

describe('resolveControlLayout anchors — preset table (control.cpp:1114-1229)', () => {
  // The four per-edge `set_anchor` case lists, verbatim. `ANCHOR_BEGIN` = 0,
  // `ANCHOR_END` = 1, and the middle list of each switch anchors that edge at 0.5.
  const edges: Array<[number, Array<[number, number[]]>]> = [
    [
      0, // Left
      [
        [0, [0, 2, 4, 10, 12, 9, 14, 15]],
        [0.5, [5, 7, 8, 13]],
        [1, [1, 3, 6, 11]],
      ],
    ],
    [
      1, // Top
      [
        [0, [0, 1, 5, 9, 11, 10, 13, 15]],
        [0.5, [4, 6, 8, 14]],
        [1, [2, 3, 7, 12]],
      ],
    ],
    [
      2, // Right
      [
        [0, [0, 2, 4, 9]],
        [0.5, [5, 7, 8, 13]],
        [1, [1, 3, 6, 10, 11, 12, 14, 15]],
      ],
    ],
    [
      3, // Bottom
      [
        [0, [0, 1, 5, 10]],
        [0.5, [4, 6, 8, 14]],
        [1, [2, 3, 7, 9, 11, 12, 13, 15]],
      ],
    ],
  ];

  for (const [edge, lists] of edges) {
    for (const [expected, presets] of lists) {
      for (const preset of presets) {
        for (const layoutMode of GATED_IN) {
          it(`preset ${preset} under layout_mode ${layoutMode} anchors edge ${edge} at ${expected}`, () => {
            expect(anchorsOf(props({ anchorsPreset: preset, layoutMode }))[edge]).toBe(expected);
          });
        }
      }
    }
  }
});

describe('resolveControlLayout anchors — the layout_mode gate (control.cpp:990-993)', () => {
  // Measured through Godot 4.6.3's own layout engine: the same `anchors_preset`
  // on three nodes that differ only in their `layout_mode` line, instantiated
  // into a 1152x648 SubViewport, reports anchors (0, 0, 0, 0) for every node
  // whose stored mode is neither ANCHORS(1) nor UNCONTROLLED(3).
  it('leaves anchors at the struct default under LAYOUT_MODE_POSITION (0)', () => {
    expect(anchorsOf(props({ anchorsPreset: 15, layoutMode: 0 }))).toEqual([0, 0, 0, 0]);
  });

  it('leaves anchors at the struct default under LAYOUT_MODE_CONTAINER (2)', () => {
    expect(anchorsOf(props({ anchorsPreset: 15, layoutMode: 2 }))).toEqual([0, 0, 0, 0]);
  });

  it('leaves anchors at the struct default when layout_mode is absent entirely', () => {
    // `stored_layout_mode` defaults to POSITION (`control.h:201`), and the
    // property is applied while the node is still an orphan, so a scene that
    // authors no `layout_mode` line never opens the gate.
    expect(anchorsOf(props({ anchorsPreset: 15 }))).toEqual([0, 0, 0, 0]);
  });

  it('still applies a preset under LAYOUT_MODE_UNCONTROLLED (3)', () => {
    expect(anchorsOf(props({ anchorsPreset: 15, layoutMode: 3 }))).toEqual([0, 0, 1, 1]);
  });
});

describe('resolveControlLayout anchors — explicit anchor_* win', () => {
  it('an authored quartet overrides what the preset would imply', () => {
    const p = props({
      anchorsPreset: 15,
      layoutMode: 1,
      anchorLeft: 0.25,
      anchorTop: 0.25,
      anchorRight: 0.75,
      anchorBottom: 0.75,
    });
    expect(anchorsOf(p)).toEqual([0.25, 0.25, 0.75, 0.75]);
  });

  it('a partially authored quartet zeroes the unauthored edges rather than falling back to the preset', () => {
    // `set_anchor` writes one edge. The others keep whatever the struct held,
    // which for a gate-closed node is the (0, 0, 0, 0) default.
    expect(anchorsOf(props({ anchorsPreset: 15, layoutMode: 1, anchorRight: 1 }))).toEqual([0, 0, 1, 0]);
  });

  it('an authored anchor survives a closed gate — set_anchor carries no layout_mode check', () => {
    const p = props({ anchorsPreset: 15, anchorRight: 1, anchorBottom: 1 });
    expect(anchorsOf(p)).toEqual([0, 0, 1, 1]);
  });

  it('an authored anchor of 0 is not mistaken for "unset"', () => {
    // 0 is falsy, so `??`, not `||`, tells it from absent.
    expect(anchorsOf(props({ anchorsPreset: 15, layoutMode: 1, anchorLeft: 0 }))).toEqual([0, 0, 0, 0]);
  });
});

describe('resolveControlLayout anchors — presets outside the table', () => {
  it('defaults to (0, 0, 0, 0) for the custom-anchors sentinel -1 (control.cpp:983-989 returns early)', () => {
    expect(anchorsOf(props({ anchorsPreset: -1, layoutMode: 1 }))).toEqual([0, 0, 0, 0]);
  });

  it('defaults to (0, 0, 0, 0) for an out-of-range preset (`ERR_FAIL_INDEX((int)p_preset, 16)`)', () => {
    expect(anchorsOf(props({ anchorsPreset: 99, layoutMode: 1 }))).toEqual([0, 0, 0, 0]);
  });

  it('defaults to (0, 0, 0, 0) when no anchors_preset is authored at all', () => {
    expect(anchorsOf(props({ layoutMode: 1 }))).toEqual([0, 0, 0, 0]);
  });

  it('defaults to (0, 0, 0, 0) for bare properties', () => {
    expect(anchorsOf(props({}))).toEqual([0, 0, 0, 0]);
  });
});

describe('resolveControlLayout offsets — the offsets side effect (control.cpp:1007-1029 → set_offsets_preset)', () => {
  // A stand-in for the node's minimum size at preset time, asymmetric so a
  // swapped axis cannot pass.
  const MIN = { x: 30, y: 12 };

  // `set_offsets_preset` (control.cpp:1231-1345) with an empty parent rect. The
  // seven wide presets take MINSIZE, so `new_size` is the minimum. The nine point
  // presets take KEEP_SIZE, whose `get_size()` is 0 outside a tree: four zeroes.
  const presetOffsets: Record<number, [number, number, number, number]> = {
    0: [0, 0, 0, 0], // TOP_LEFT
    1: [0, 0, 0, 0], // TOP_RIGHT
    2: [0, 0, 0, 0], // BOTTOM_LEFT
    3: [0, 0, 0, 0], // BOTTOM_RIGHT
    4: [0, 0, 0, 0], // CENTER_LEFT
    5: [0, 0, 0, 0], // CENTER_TOP
    6: [0, 0, 0, 0], // CENTER_RIGHT
    7: [0, 0, 0, 0], // CENTER_BOTTOM
    8: [0, 0, 0, 0], // CENTER
    9: [0, 0, 30, 0], // LEFT_WIDE: right edge at ANCHOR_BEGIN gets `+ new_size.x`
    10: [0, 0, 0, 12], // TOP_WIDE: bottom edge at ANCHOR_BEGIN gets `+ new_size.y`
    11: [-30, 0, 0, 0], // RIGHT_WIDE: left edge at ANCHOR_END gets `- new_size.x`
    12: [0, -12, 0, 0], // BOTTOM_WIDE: top edge at ANCHOR_END gets `- new_size.y`
    13: [-15, 0, 15, 0], // VCENTER_WIDE: both horizontal edges at 0.5, split
    14: [0, -6, 0, 6], // HCENTER_WIDE: both vertical edges at 0.5, split
    15: [0, 0, 0, 0], // FULL_RECT: every edge at an anchor whose term vanishes
  };

  for (const [preset, expected] of Object.entries(presetOffsets)) {
    for (const layoutMode of GATED_IN) {
      it(`preset ${preset} under layout_mode ${layoutMode} writes ${JSON.stringify(expected)}`, () => {
        expect(offsetsOf(props({ anchorsPreset: Number(preset), layoutMode }), () => MIN)).toEqual(expected);
      });
    }
  }

  it('uses (0, 0) for a wide preset whose type contributes no minimum of its own', () => {
    expect(offsetsOf(props({ anchorsPreset: 11, layoutMode: 1 }), () => ({ x: 0, y: 0 }))).toEqual([
      0, 0, 0, 0,
    ]);
  });
});

describe('resolveControlLayout offsets — authored offset_* win over the side effect', () => {
  const MIN = { x: 30, y: 12 };

  it('an authored quartet overrides every side the preset would have written', () => {
    const p = props({
      anchorsPreset: 11,
      layoutMode: 1,
      offsetLeft: -100,
      offsetTop: 5,
      offsetRight: -10,
      offsetBottom: 40,
    });
    expect(offsetsOf(p, () => MIN)).toEqual([-100, 5, -10, 40]);
  });

  it('a partially authored quartet overrides only the sides it states', () => {
    // `offset_*` are serialised after `anchors_preset` (control.cpp's ADD_PROPERTY
    // order), so each authored side lands on top of what the preset wrote and
    // the unauthored ones keep it.
    expect(offsetsOf(props({ anchorsPreset: 11, layoutMode: 1, offsetTop: 7 }), () => MIN)).toEqual([
      -30, 7, 0, 0,
    ]);
  });

  it('an authored offset of 0 is not mistaken for "unset"', () => {
    expect(offsetsOf(props({ anchorsPreset: 11, layoutMode: 1, offsetLeft: 0 }), () => MIN)).toEqual([
      0, 0, 0, 0,
    ]);
  });

  it('reads the PRESET’s anchors, not an authored anchor_* that overrides them later', () => {
    // `set_offsets_preset` reads the anchors `set_anchors_preset` just wrote. The
    // file's `anchor_*` line comes later and moves the anchors, not the offsets:
    // RIGHT_WIDE's left anchor is 1, so the left offset is the full `-new_size.x`
    // though the node ends anchored at 0.5.
    const p = props({ anchorsPreset: 11, layoutMode: 1, anchorLeft: 0.5, anchorRight: 0.5 });
    expect(offsetsOf(p, () => MIN)).toEqual([-30, 0, 0, 0]);
  });
});

describe('resolveControlLayout offsets — the same gate as the anchors half', () => {
  const MIN = { x: 30, y: 12 };

  it('writes nothing under LAYOUT_MODE_POSITION (0)', () => {
    expect(offsetsOf(props({ anchorsPreset: 11, layoutMode: 0 }), () => MIN)).toEqual([0, 0, 0, 0]);
  });

  it('writes nothing under LAYOUT_MODE_CONTAINER (2)', () => {
    expect(offsetsOf(props({ anchorsPreset: 11, layoutMode: 2 }), () => MIN)).toEqual([0, 0, 0, 0]);
  });

  it('writes nothing when layout_mode is absent entirely, leaving authored offsets alone', () => {
    const p = props({
      anchorsPreset: 11,
      offsetLeft: 40,
      offsetTop: 40,
      offsetRight: 240,
      offsetBottom: 160,
    });
    expect(offsetsOf(p, () => MIN)).toEqual([40, 40, 240, 160]);
  });

  it('writes nothing for the custom-anchors sentinel -1', () => {
    expect(offsetsOf(props({ anchorsPreset: -1, layoutMode: 1, offsetLeft: 12 }), () => MIN)).toEqual([
      12, 0, 0, 0,
    ]);
  });

  it('writes nothing for an out-of-range preset', () => {
    expect(offsetsOf(props({ anchorsPreset: 99, layoutMode: 1 }), () => MIN)).toEqual([0, 0, 0, 0]);
  });

  it('writes nothing when no anchors_preset is authored at all', () => {
    expect(offsetsOf(props({ layoutMode: 1, offsetBottom: 3 }), () => MIN)).toEqual([0, 0, 0, 3]);
  });
});

describe('resolveControlLayout offsets — measured against Godot 4.6.3 get_rect()/offsets', () => {
  // Measured in a settled 1152x648 SubViewport through `Control.offset_*`. Each
  // row's minimum size is Godot's `get_minimum_size()` with default properties:
  // `SceneState::instantiate` applies `anchors_preset` before a type's own
  // properties (`text`, `texture`), which follow `Control`'s.
  const measured: Array<[string, number, { x: number; y: number }, [number, number, number, number]]> = [
    ['a Label under TOP_WIDE', 10, { x: 1, y: 23 }, [0, 0, 0, 23]],
    ['a Label under RIGHT_WIDE', 11, { x: 1, y: 23 }, [-1, 0, 0, 0]],
    ['a Button under BOTTOM_WIDE', 12, { x: 8, y: 8 }, [0, -8, 0, 0]],
    ['a Panel under VCENTER_WIDE', 13, { x: 0, y: 0 }, [0, 0, 0, 0]],
  ];

  for (const [label, preset, min, expected] of measured) {
    it(`${label} takes ${JSON.stringify(expected)}`, () => {
      expect(offsetsOf(props({ anchorsPreset: preset, layoutMode: 1 }), () => min)).toEqual(expected);
    });
  }
});

describe('resolveControlLayout grow direction — horizontal preset table (control.cpp:1375-1399)', () => {
  // The three `set_h_grow_direction` case lists, verbatim.
  const horizontal: Array<[number, number[]]> = [
    [END, [0, 2, 4, 9]], // TOP_LEFT, BOTTOM_LEFT, CENTER_LEFT, LEFT_WIDE
    [BEGIN, [1, 3, 6, 11]], // TOP_RIGHT, BOTTOM_RIGHT, CENTER_RIGHT, RIGHT_WIDE
    [BOTH, [5, 7, 8, 10, 12, 13, 14, 15]], // CENTER_TOP, CENTER_BOTTOM, CENTER, TOP_WIDE, BOTTOM_WIDE, VCENTER_WIDE, HCENTER_WIDE, FULL_RECT
  ];

  for (const [expected, presets] of horizontal) {
    for (const preset of presets) {
      for (const layoutMode of GATED_IN) {
        it(`preset ${preset} under layout_mode ${layoutMode} grows ${expected} horizontally`, () => {
          expect(growOf(props({ anchorsPreset: preset, layoutMode }))[0]).toBe(expected);
        });
      }
    }
  }
});

describe('resolveControlLayout grow direction — vertical preset table (control.cpp:1401-1427)', () => {
  // The three `set_v_grow_direction` case lists, verbatim.
  const vertical: Array<[number, number[]]> = [
    [END, [0, 1, 5, 10]], // TOP_LEFT, TOP_RIGHT, CENTER_TOP, TOP_WIDE
    [BEGIN, [2, 3, 7, 12]], // BOTTOM_LEFT, BOTTOM_RIGHT, CENTER_BOTTOM, BOTTOM_WIDE
    [BOTH, [4, 6, 8, 9, 11, 13, 14, 15]], // CENTER_LEFT, CENTER_RIGHT, CENTER, LEFT_WIDE, RIGHT_WIDE, VCENTER_WIDE, HCENTER_WIDE, FULL_RECT
  ];

  for (const [expected, presets] of vertical) {
    for (const preset of presets) {
      for (const layoutMode of GATED_IN) {
        it(`preset ${preset} under layout_mode ${layoutMode} grows ${expected} vertically`, () => {
          expect(growOf(props({ anchorsPreset: preset, layoutMode }))[1]).toBe(expected);
        });
      }
    }
  }
});

describe('resolveControlLayout grow direction — the layout_mode gate (control.cpp:991-993)', () => {
  it('leaves both axes at the struct default under LAYOUT_MODE_POSITION (0)', () => {
    expect(growOf(props({ anchorsPreset: 8, layoutMode: 0 }))).toEqual([END, END]);
  });

  it('leaves both axes at the struct default under LAYOUT_MODE_CONTAINER (2)', () => {
    // A container-managed child never runs the preset setter, so its serialised
    // `anchors_preset` is non-operational even when present.
    expect(growOf(props({ anchorsPreset: 15, layoutMode: 2 }))).toEqual([END, END]);
  });

  it('leaves both axes at the struct default when layout_mode is absent entirely', () => {
    expect(growOf(props({ anchorsPreset: 8 }))).toEqual([END, END]);
  });
});

describe('resolveControlLayout grow direction — authored grow_horizontal/grow_vertical win', () => {
  it('an authored pair overrides what the preset would imply', () => {
    const p = props({ anchorsPreset: 8, layoutMode: 1, growHorizontal: BEGIN, growVertical: END });
    expect(growOf(p)).toEqual([BEGIN, END]);
  });

  it('one authored axis overrides only that axis, the other still derives', () => {
    // CENTER (8) implies BOTH on both axes. Only horizontal is authored here.
    const p = props({ anchorsPreset: 8, layoutMode: 1, growHorizontal: BEGIN });
    expect(growOf(p)).toEqual([BEGIN, BOTH]);
  });

  it('an authored value survives a closed gate', () => {
    const p = props({ anchorsPreset: 8, layoutMode: 2, growHorizontal: BOTH, growVertical: BEGIN });
    expect(growOf(p)).toEqual([BOTH, BEGIN]);
  });

  it('an authored GROW_DIRECTION_BEGIN (0) is not mistaken for "unset"', () => {
    // 0 is falsy, so `??`, not `||`, tells it from absent.
    const p = props({ anchorsPreset: 15, layoutMode: 1, growHorizontal: BEGIN, growVertical: BEGIN });
    expect(growOf(p)).toEqual([BEGIN, BEGIN]);
  });
});

describe('resolveControlLayout — no reliable order', () => {
  it('keeps every authored offset after a full-rect preset, in editor-save order', () => {
    const p = props({
      anchorsPreset: 15,
      layoutMode: 1,
      offsetLeft: 40,
      offsetTop: 40,
      offsetRight: 240,
      offsetBottom: 160,
    });
    expect(resolveControlLayout(p, undefined, () => ({ x: 30, y: 12 }))).toEqual({
      anchors: [0, 0, 1, 1],
      offsets: [40, 40, 240, 160],
      growHorizontal: BOTH,
      growVertical: BOTH,
    });
  });
});

describe('resolveControlLayout — a property named like an object key', () => {
  it.each(['constructor', 'toString'])('ignores the key %s', (key) => {
    const p = props({ anchorsPreset: 15, layoutMode: 1 });
    const keys = ['layout_mode', 'anchors_preset'];
    const noMinimum = () => ({ x: 0, y: 0 });
    expect(resolveControlLayout(p, [...keys, key], noMinimum)).toEqual(
      resolveControlLayout(p, keys, noMinimum)
    );
  });
});

describe('resolveControlLayout — file-order simulation (ADR-0035, Option B)', () => {
  // The ADR's measured case: only the order against `anchors_preset = 15` changes.
  // `_set_anchors_layout_preset` (control.cpp:982-1032) writes the offsets, so a
  // later `offset_*` line (`Control::set_offset`, control.cpp:798-805) overwrites
  // the preset, and the preset overwrites an earlier one.
  it('offsets authored BEFORE anchors_preset=15 are wiped to the preset default', () => {
    const p = props({
      anchorsPreset: 15,
      layoutMode: 1,
      offsetLeft: 40,
      offsetTop: 40,
      offsetRight: 240,
      offsetBottom: 160,
    });
    const orderedKeys = [
      'layout_mode',
      'offset_left',
      'offset_top',
      'offset_right',
      'offset_bottom',
      'anchors_preset',
    ];
    const result = resolveControlLayout(p, orderedKeys, () => ({ x: 0, y: 0 }));
    expect(result.anchors).toEqual([0, 0, 1, 1]);
    expect(result.offsets).toEqual([0, 0, 0, 0]);
  });

  it('offsets authored AFTER anchors_preset=15 survive', () => {
    const p = props({
      anchorsPreset: 15,
      layoutMode: 1,
      offsetLeft: 40,
      offsetTop: 40,
      offsetRight: 240,
      offsetBottom: 160,
    });
    const orderedKeys = [
      'layout_mode',
      'anchors_preset',
      'offset_left',
      'offset_top',
      'offset_right',
      'offset_bottom',
    ];
    const result = resolveControlLayout(p, orderedKeys, () => ({ x: 0, y: 0 }));
    expect(result.anchors).toEqual([0, 0, 1, 1]);
    expect(result.offsets).toEqual([40, 40, 240, 160]);
  });

  it('anchors_preset authored BEFORE layout_mode does nothing at all — the gate reads stale state (control.cpp:991-993)', () => {
    const p = props({
      anchorsPreset: 15,
      layoutMode: 1,
      offsetLeft: 40,
      offsetTop: 40,
      offsetRight: 240,
      offsetBottom: 160,
    });
    const orderedKeys = [
      'anchors_preset',
      'layout_mode',
      'offset_left',
      'offset_top',
      'offset_right',
      'offset_bottom',
    ];
    const result = resolveControlLayout(p, orderedKeys, () => ({ x: 0, y: 0 }));
    // The preset never ran (gate was still closed when it fired), so anchors
    // and grow direction stay at the struct default and the offsets, authored
    // after the (inert) preset, land unopposed.
    expect(result.anchors).toEqual([0, 0, 0, 0]);
    expect(result.offsets).toEqual([40, 40, 240, 160]);
    expect(result.growHorizontal).toBe(1); // GROW_DIRECTION_END, control.h:209
    expect(result.growVertical).toBe(1); // GROW_DIRECTION_END, control.h:210
  });

  it('anchor_* and grow_* authored before the preset are wiped identically to offset_*', () => {
    const p = props({
      anchorsPreset: 15,
      layoutMode: 1,
      anchorLeft: 0.25,
      anchorTop: 0.25,
      anchorRight: 0.75,
      anchorBottom: 0.75,
      growHorizontal: 0,
      growVertical: 0,
    });
    const orderedKeys = [
      'layout_mode',
      'anchor_left',
      'anchor_top',
      'anchor_right',
      'anchor_bottom',
      'grow_horizontal',
      'grow_vertical',
      'anchors_preset',
    ];
    const result = resolveControlLayout(p, orderedKeys, () => ({ x: 0, y: 0 }));
    expect(result.anchors).toEqual([0, 0, 1, 1]); // FULL_RECT's own anchors
    expect(result.growHorizontal).toBe(2); // GROW_DIRECTION_BOTH, FULL_RECT's own table entry
    expect(result.growVertical).toBe(2);
  });

  it('anchor_* and grow_* authored AFTER the preset survive', () => {
    const p = props({
      anchorsPreset: 15,
      layoutMode: 1,
      anchorLeft: 0.25,
      anchorTop: 0.25,
      anchorRight: 0.75,
      anchorBottom: 0.75,
      growHorizontal: 0,
      growVertical: 0,
    });
    const orderedKeys = [
      'layout_mode',
      'anchors_preset',
      'anchor_left',
      'anchor_top',
      'anchor_right',
      'anchor_bottom',
      'grow_horizontal',
      'grow_vertical',
    ];
    const result = resolveControlLayout(p, orderedKeys, () => ({ x: 0, y: 0 }));
    expect(result.anchors).toEqual([0.25, 0.25, 0.75, 0.75]);
    expect(result.growHorizontal).toBe(0);
    expect(result.growVertical).toBe(0);
  });

  it('an explicitly authored layout_mode = 0 wipes anchor_*/offset_*/grow_* authored before it (control.cpp:919-935,927-930 — the fifth pair)', () => {
    const p = props({
      layoutMode: 0,
      offsetLeft: 40,
      offsetTop: 40,
      offsetRight: 240,
      offsetBottom: 160,
      growHorizontal: 0,
    });
    const orderedKeys = [
      'offset_left',
      'offset_top',
      'offset_right',
      'offset_bottom',
      'grow_horizontal',
      'layout_mode',
    ];
    const result = resolveControlLayout(p, orderedKeys, () => ({ x: 0, y: 0 }));
    expect(result.anchors).toEqual([0, 0, 0, 0]);
    // `PRESET_MODE_KEEP_SIZE` keeps `get_size()`, and `_size_changed` wrote this
    // orphan a 200x120 `size_cache` outside its `is_inside_tree()` guard. So the
    // reset moves the node to the origin at that size.
    expect(result.offsets).toEqual([0, 0, 200, 120]);
    expect(result.growHorizontal).toBe(1); // TOP_LEFT's own table entry, GROW_DIRECTION_END
    expect(result.growVertical).toBe(1);
  });

  // `control.cpp:927`
  it.each<[string, Partial<ControlProperties>, number[]]>([
    ['nothing is authored before it', {}, [0, 0, 0, 0]],
    ['an offset before it has the value it had', { offsetLeft: 0 }, [0, 0, 0, 0]],
    ['a grow direction before it has the value it had', { growVertical: 1 }, [0, 0, 0, 0]],
    ['an offset before it changes', { offsetRight: 20 }, [0, 0, 30, 12]],
    ['a grow direction before it changes', { growHorizontal: 0 }, [0, 0, 30, 12]],
  ])('layout_mode = 0 keeps the size the node has where %s', (_name, before, offsets) => {
    const keys = {
      offsetLeft: 'offset_left',
      offsetRight: 'offset_right',
      growHorizontal: 'grow_horizontal',
      growVertical: 'grow_vertical',
    };
    const orderedKeys = [...Object.keys(before).map((key) => keys[key as keyof typeof keys]), 'layout_mode'];
    const result = resolveControlLayout(props({ ...before, layoutMode: 0 }), orderedKeys, () => ({
      x: 30,
      y: 12,
    }));
    expect(result.offsets).toEqual(offsets);
  });

  it('an explicitly authored layout_mode = 0 does NOT wipe values authored after it', () => {
    const p = props({ layoutMode: 0, offsetLeft: 40 });
    const orderedKeys = ['layout_mode', 'offset_left'];
    const result = resolveControlLayout(p, orderedKeys, () => ({ x: 0, y: 0 }));
    expect(result.offsets).toEqual([40, 0, 0, 0]);
  });

  it('a preset outside 0..15 (ERR_FAIL_INDEX) leaves whatever state came before it untouched', () => {
    const p = props({ anchorsPreset: 99, layoutMode: 1, anchorLeft: 0.3 });
    const orderedKeys = ['layout_mode', 'anchor_left', 'anchors_preset'];
    const result = resolveControlLayout(p, orderedKeys, () => ({ x: 0, y: 0 }));
    expect(result.anchors).toEqual([0.3, 0, 0, 0]);
  });

  it('a malformed (unparsed) property at its ordered position is skipped, not applied as NaN', () => {
    // `anchorsPreset` parsed to `undefined`, such as for an unparseable float: the
    // key is in the raw order with no value to apply.
    const p = props({ layoutMode: 1, offsetLeft: 5 });
    const orderedKeys = ['layout_mode', 'anchors_preset', 'offset_left'];
    const result = resolveControlLayout(p, orderedKeys, () => ({ x: 0, y: 0 }));
    expect(result.offsets[0]).toBe(5);
    expect(Number.isNaN(result.anchors[0])).toBe(false);
  });
});

describe('appliedPreset', () => {
  it('is the preset under each layout mode that applies one', () => {
    expect(GATED_IN.map((layoutMode) => appliedPreset(props({ anchorsPreset: 0, layoutMode })))).toEqual([
      0, 0,
    ]);
    expect(appliedPreset(props({ anchorsPreset: 15, layoutMode: 1 }))).toBe(15);
  });

  it('is undefined under each layout mode that applies none', () => {
    for (const layoutMode of [undefined, 0, 2]) {
      expect(appliedPreset(props({ anchorsPreset: 15, layoutMode }))).toBeUndefined();
    }
  });

  it('is undefined for no preset, the custom one and one out of the table', () => {
    for (const anchorsPreset of [undefined, -1, 16]) {
      expect(appliedPreset(props({ anchorsPreset, layoutMode: 1 }))).toBeUndefined();
    }
  });
});

describe('resolveControlLayout grow direction — presets outside the table', () => {
  it('defaults to END/END for the custom-anchors sentinel -1 (control.cpp:983-989 returns early)', () => {
    expect(growOf(props({ anchorsPreset: -1, layoutMode: 1 }))).toEqual([END, END]);
  });

  it('defaults to END/END for an out-of-range preset (neither switch has a `default:` case)', () => {
    expect(growOf(props({ anchorsPreset: 99, layoutMode: 1 }))).toEqual([END, END]);
  });

  it('defaults to END/END when no anchors_preset is authored at all', () => {
    expect(growOf(props({ layoutMode: 1 }))).toEqual([END, END]);
  });

  it('defaults to END/END for bare properties', () => {
    expect(growOf(props({}))).toEqual([END, END]);
  });
});

describe('anchoredRect (control.cpp:1762-1771)', () => {
  const PARENT = { x: 30, y: 40, w: 1000, h: 600 };

  it('adds each anchor times the size of the parent, whose origin does not enter', () => {
    expect(anchoredRect([0.25, 0.5, 1, 1], [10, 20, -30, -40], PARENT)).toEqual({
      x: 260,
      y: 320,
      w: 710,
      h: 240,
    });
  });

  it('spans 80 from 200.4 to 280.4, which a double puts just below', () => {
    const { w, h } = anchoredRect([0, 0, 0, 0], [200.4, 200.4, 280.4, 280.4], PARENT);
    expect([w, h]).toEqual([80, 80]);
  });

  it('keeps a negative extent, which the floor lifts later', () => {
    expect(anchoredRect([0, 0, 0, 0], [50, 0, 20, 0], PARENT).w).toBe(-30);
  });
});
