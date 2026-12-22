import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes';
import { nodeDefaultText } from '../../../../godot/classdb/nodeDefault';
import { DEFAULT_SIZE_FLAGS } from '../../../../godot/scene/control';
import { TscnParser } from '../../../../parser/TscnParser';
import { parsedNode } from '../../../../parser/testing/parserKit';
import { useBuildSolveTree } from '../../../../r3f/controls/native/buildSolveTree';
import { createSolveContext, solveControlTree } from '../../../../r3f/controls/native/controlRectSolver';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { measureText } from '../../../../r3f/controls/native/text/measurer';
import type { ControlProperties } from '../control/types';
import '../../../../r3f/nodes/index';
import '../../../../r3f/controls/index';

const VIEWPORT = { x: 0, y: 0, w: 1152, h: 648 };

const flagsOf = (type: string, raw: Record<string, string> = {}) => {
  const props = parsedNode({ name: 'Bar', type }, raw).properties as ControlProperties;
  return {
    horizontal: props.sizeFlagsHorizontal ?? DEFAULT_SIZE_FLAGS,
    vertical: props.sizeFlagsVertical ?? DEFAULT_SIZE_FLAGS,
  };
};

const TYPES = nodeRegistry.getAllTypeNames().filter((type) => descendsFromClass(type, 'Control'));

describe('the size flags of a Control that its scene leaves unset', () => {
  it.each(TYPES)('are the defaults ClassDB gives %s', (type) => {
    expect(flagsOf(type)).toEqual({
      horizontal: Number(nodeDefaultText(type, 'size_flags_horizontal')),
      vertical: Number(nodeDefaultText(type, 'size_flags_vertical')),
    });
  });

  it.each(TYPES)('give way to the flags the scene states on %s', (type) => {
    expect(flagsOf(type, { size_flags_horizontal: '1', size_flags_vertical: '1' })).toEqual({
      horizontal: 1,
      vertical: 1,
    });
  });
});

// Each rect is `get_rect()` of the child in Godot 4.6.3.
const IN_A_CONTAINER = [
  { box: 'HBoxContainer', type: 'HScrollBar', raw: '', rect: { x: 0, y: 0, w: 8, h: 8 } },
  { box: 'HBoxContainer', type: 'HSlider', raw: '', rect: { x: 0, y: 0, w: 8, h: 16 } },
  { box: 'HBoxContainer', type: 'ProgressBar', raw: '', rect: { x: 0, y: 0, w: 4, h: 27 } },
  { box: 'VBoxContainer', type: 'VScrollBar', raw: '', rect: { x: 0, y: 0, w: 8, h: 8 } },
  { box: 'VBoxContainer', type: 'VSlider', raw: '', rect: { x: 0, y: 0, w: 16, h: 8 } },
  { box: 'PanelContainer', type: 'HSlider', raw: '', rect: { x: 0, y: 0, w: 300, h: 16 } },
  {
    box: 'HBoxContainer',
    type: 'HSlider',
    raw: 'size_flags_vertical = 1',
    rect: { x: 0, y: 0, w: 8, h: 82 },
  },
];

describe('the cross axis of a Range in a container', () => {
  it.each(IN_A_CONTAINER)('$type in $box with "$raw"', ({ box, type, raw, rect }) => {
    const { nodes } = new TscnParser().parse(`[gd_scene format=3]

[node name="Box" type="${box}"]
offset_right = 300.0
offset_bottom = 82.0

[node name="Bar" type="${type}" parent="."]
${raw}
`);
    const { tree } = renderHook(() => useBuildSolveTree(nodes, [], [])).result.current;
    const solved = solveControlTree(tree, VIEWPORT, createSolveContext(nativeTheme(1), measureText));
    expect(solved.get('Box/Bar')?.rect).toEqual(rect);
  });
});
