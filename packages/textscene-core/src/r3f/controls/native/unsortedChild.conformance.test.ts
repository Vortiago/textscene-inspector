import { describe, expect, it } from 'vitest';
import '../index';
import { transform2DFromParts } from '../../../godot/math/transform2d';
import { TextureRectExpandMode } from '../../../godot/scene/gui';
import { parseBareNode } from '../testing/probeScene';
import { createSolveContext, solveControlTree, type SolvedControl } from './controlRectSolver';
import { nativeTheme } from './nativeTheme';
import type { SolveNode } from './solveTree';
import { solvedDrawTransformOf } from './solvedSortInputs';
import { measureText } from './text/measurer';
import { controlNode, solveNode, withThemeItems } from './testing/solveNode';

const VIEWPORT = { x: 0, y: 0, w: 1152, h: 648 };
const SIZE_200 = { offsetRight: 200, offsetBottom: 200 };
const OWN_ANCHORS = {
  customMinimumSize: { x: 0, y: 50 },
  anchorLeft: 0.5,
  anchorRight: 1,
  offsetLeft: 7,
  offsetTop: 9,
  rotation: 0.5,
  scale: { x: 2, y: 2 },
};
const OWN_ANCHORS_RECT = { x: 107, y: 9, w: 93, h: 50 };
const KEPT = { rotation: 0.5, scale: { x: 2, y: 2 } };
const RESET = { rotation: 0, scale: { x: 1, y: 1 } };

const SORTS_IN_TREE = [
  'VBoxContainer',
  'HBoxContainer',
  'BoxContainer',
  'HSplitContainer',
  'VSplitContainer',
  'SplitContainer',
  'GridContainer',
  'CenterContainer',
  'MarginContainer',
  'ScrollContainer',
  'PanelContainer',
  'AspectRatioContainer',
  'FlowContainer',
  'HFlowContainer',
  'VFlowContainer',
  'GraphElement',
  'GraphNode',
  'GraphFrame',
];

function control(
  path: string,
  type: string,
  properties: object,
  { children = [], ...overrides }: Partial<SolveNode> = {}
): SolveNode {
  const node = controlNode(path, type, properties);
  return withThemeItems({ ...solveNode(), path, node, children, ...overrides });
}

/** The rect of `path` below `container`, with the rotation and scale it draws. */
function placed(container: SolveNode, path = 'Box/Child') {
  const solved = solveControlTree([container], VIEWPORT, createSolveContext(nativeTheme(1), measureText));
  const child = container.children.find((candidate) => candidate.path === path)!;
  const entry: SolvedControl = solved.get(path)!;
  const { rotation, scale } = solvedDrawTransformOf(child, entry);
  return { rect: entry.rect, rotation, scale };
}

/** `type` with one child on its own anchors, with neither of them visible in the tree. */
function hiddenContainer(type: string): SolveNode {
  const child = control('Box/Child', 'Control', OWN_ANCHORS, { parentVisibleInTree: false });
  return control('Box', type, { ...SIZE_200, visible: false }, { children: [child] });
}

// Every rect here is `position` and `size` in Godot 4.6.3 after six frames.
describe('a child its container does not sort (container.cpp:143-155)', () => {
  it.each(SORTS_IN_TREE)('stays on its own anchors in a hidden %s', (type) => {
    expect(placed(hiddenContainer(type))).toEqual({ rect: OWN_ANCHORS_RECT, ...KEPT });
  });

  it.each(SORTS_IN_TREE)('stays on its own anchors while it is hidden in a shown %s', (type) => {
    const child = control('Box/Child', 'Control', { ...OWN_ANCHORS, visible: false });
    const box = control('Box', type, SIZE_200, { children: [child] });
    expect(placed(box)).toEqual({ rect: OWN_ANCHORS_RECT, ...KEPT });
  });

  it('stays on its own anchors in a shown container below a hidden Control', () => {
    const child = control('Box/Child', 'Control', OWN_ANCHORS, { parentVisibleInTree: false });
    const box = control('Box', 'VBoxContainer', SIZE_200, { children: [child], parentVisibleInTree: false });
    expect(placed(box)).toEqual({ rect: OWN_ANCHORS_RECT, ...KEPT });
  });

  it('stays on its own anchors in a hidden ColorPicker, which grows to its minimum', () => {
    expect(placed(hiddenContainer('ColorPicker'))).toEqual({
      rect: { x: 156, y: 9, w: 142, h: 50 },
      ...KEPT,
    });
  });

  it('stays on its own anchors in a folded FoldableContainer (foldable_container.cpp:382-384)', () => {
    const child = control('Box/Child', 'Control', { ...OWN_ANCHORS, visible: false });
    const box = control('Box', 'FoldableContainer', { ...SIZE_200, folded: true }, { children: [child] });
    expect(placed(box)).toEqual({ rect: OWN_ANCHORS_RECT, ...KEPT });
  });

  it('stays on its own anchors as a proportional TextureRect that an AspectRatioContainer skips', () => {
    const expandMode = TextureRectExpandMode.EXPAND_FIT_WIDTH_PROPORTIONAL;
    const anchors = { ...OWN_ANCHORS, customMinimumSize: undefined, anchorBottom: 1, expandMode };
    const child = control('Box/Child', 'TextureRect', anchors, { textureSize: { x: 64, y: 32 } });
    const box = control('Box', 'AspectRatioContainer', SIZE_200, { children: [child] });
    expect(placed(box)).toEqual({ rect: { x: 198, y: 9, w: 382, h: 191 }, ...KEPT });
  });

  it('keeps its rotation and scale while it is top_level', () => {
    const child = control('Box/Child', 'Control', { ...OWN_ANCHORS, topLevel: true });
    const box = control('Box', 'VBoxContainer', SIZE_200, { children: [child] });
    expect(placed(box)).toMatchObject(KEPT);
  });

  it('keeps its rotation and scale below a Node2D', () => {
    const skippedTransform = transform2DFromParts(0, { x: 1, y: 1 }, 0, { x: 0, y: 0 });
    const child = control('Box/Child', 'Control', OWN_ANCHORS, { skippedTransform });
    const box = control('Box', 'VBoxContainer', SIZE_200, { children: [child] });
    expect(placed(box)).toMatchObject(KEPT);
  });

  it('still counts for the minimum size of a hidden container (box_container.cpp:246)', () => {
    const child = control('Box/Child', 'Control', OWN_ANCHORS, { parentVisibleInTree: false });
    const box = control('Box', 'VBoxContainer', { visible: false }, { children: [child] });
    const solved = solveControlTree([box], VIEWPORT, createSolveContext(nativeTheme(1), measureText));
    expect(solved.get('Box')?.rect).toEqual({ x: 0, y: 0, w: 0, h: 50 });
  });
});

describe('a container that places its child while hidden', () => {
  it('fits the child of a FoldableContainer (foldable_container.cpp:377)', () => {
    const rect = { x: 4, y: 28, w: 192, h: 168 };
    expect(placed(hiddenContainer('FoldableContainer'))).toEqual({ rect, ...RESET });
  });

  it('sets the anchors of the shown page of a TabContainer (tab_container.cpp:380-395)', () => {
    const rect = { x: 0, y: 31, w: 200, h: 169 };
    expect(placed(hiddenContainer('TabContainer'))).toEqual({ rect, ...KEPT });
  });

  it('leaves the child of a GraphEdit on its own anchors (graph_edit.cpp:441-444)', () => {
    expect(placed(hiddenContainer('GraphEdit'))).toEqual({ rect: OWN_ANCHORS_RECT, ...KEPT });
  });
});

describe('a child placed without fit_child_in_rect', () => {
  it('keeps its rotation and scale on the shown page of a TabContainer, and a hidden page its anchors', () => {
    const shown = control('Box/Shown', 'Control', OWN_ANCHORS);
    const hidden = control('Box/Hidden', 'Control', { ...OWN_ANCHORS, visible: false });
    const box = control('Box', 'TabContainer', SIZE_200, { children: [shown, hidden] });
    expect(placed(box, 'Box/Shown')).toEqual({ rect: { x: 0, y: 31, w: 200, h: 169 }, ...KEPT });
    expect(placed(box, 'Box/Hidden')).toEqual({ rect: OWN_ANCHORS_RECT, ...KEPT });
  });

  it.each(['PopupPanel', 'AcceptDialog', 'ConfirmationDialog'])(
    'keeps its rotation and scale in a %s (popup.cpp:365-366, dialogs.cpp:257-258)',
    (type) => {
      const child = control('Box/Child', 'Control', OWN_ANCHORS);
      const dialog = control('Box', type, parseBareNode(type).properties, { children: [child] });
      expect(placed(dialog)).toMatchObject(KEPT);
    }
  );
});
