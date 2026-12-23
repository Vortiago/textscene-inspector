import { describe, expect, it } from 'vitest';
import '../index';
import { controlComponentRegistry } from '../ControlComponentRegistry';
import { parseBareNode } from '../testing/probeScene';
import { AutowrapMode } from '../../../godot/text/textServerEnums';
import { LineEditExpandMode, ScrollMode, TextureRectExpandMode } from '../../../godot/scene/gui';
import type { Rect2 } from '../../../godot/math/rect2';
import type { Vector2 } from '../../../godot/math/vector';
import { createSolveContext } from './controlRectSolver';
import { nativeTheme } from './nativeTheme';
import { controlSolverRegistry } from './solverRegistry';
import type { SolveNode } from './solveTree';
import { measureText } from './text/measurer';
import { themedControl } from './testing/solveNode';

const THEME = nativeTheme(1);
const ICON_SIZE = { x: 48, y: 32 };

const SCROLL_MODES = Object.values(ScrollMode);
const PROPERTIES: object[] = [
  {},
  ...Object.values(AutowrapMode).flatMap((autowrapMode) =>
    [true, false].map((fitToLongestItem) => ({ autowrapMode, text: 'Two words', fitToLongestItem }))
  ),
  ...SCROLL_MODES.flatMap((horizontalScrollMode) =>
    SCROLL_MODES.map((verticalScrollMode) => ({ horizontalScrollMode, verticalScrollMode }))
  ),
  ...Object.values(LineEditExpandMode).flatMap((iconExpandMode) =>
    [0, 1].map((anchorRight) => ({ iconExpandMode, anchorRight, rightIcon: 'SubResource("Icon")' }))
  ),
  ...Object.values(TextureRectExpandMode).map((expandMode) => ({ expandMode })),
  ...Object.values(AutowrapMode).map((autowrapMode) => ({
    fitContent: true,
    autowrapMode,
    text: 'Two words',
  })),
  { autoHeight: true, maxColumns: 0, items: [{ text: 'One' }, { text: 'Two' }] },
  { fitContentHeight: true, wrapMode: 1, text: 'Two words' },
];

function controlOf(type: string, properties: object): SolveNode {
  const child = themedControl('Probe/Child', 'Control', { customMinimumSize: { x: 80, y: 300 } });
  const own = { ...parseBareNode(type).properties, ...properties };
  const textures = { textureSize: ICON_SIZE, textureSlots: { right_icon: ICON_SIZE } };
  return themedControl('Probe', type, own, { children: [child], ...textures });
}

/** Whether the minimum size of `n` reads a side of its rect of an earlier pass. */
function readsEarlierRect(n: SolveNode): boolean {
  let isRead = false;
  const side = (value: number) => ({
    get: () => {
      isRead = true;
      return value;
    },
  });
  const rect = Object.defineProperties({}, { x: side(0), y: side(0), w: side(40), h: side(20) }) as Rect2;
  const extent = Object.defineProperties({}, { x: side(40), y: side(20) }) as Vector2;
  const earlier = { tentativeRect: () => rect, entered: () => ({ extent: () => extent, rect: () => rect }) };
  const ctx = createSolveContext(THEME, measureText, earlier);
  controlSolverRegistry.minimumSize(n.node.type)?.(n, ctx);
  return isRead;
}

// The solve keeps the minimum size of the first pass for a node that declares no read.
describe('a Control type whose minimum size reads its own rect', () => {
  it.each(controlComponentRegistry.getAllTypeNames())('%s declares each node that does', (type) => {
    const undeclared = PROPERTIES.filter((properties) => {
      const n = controlOf(type, properties);
      return readsEarlierRect(n) && !controlSolverRegistry.readsTentativeRect(n);
    });
    expect(undeclared).toEqual([]);
  });

  it.each([
    'Button',
    'CodeEdit',
    'ItemList',
    'Label',
    'LineEdit',
    'OptionButton',
    'RichTextLabel',
    'ScrollContainer',
    'TextEdit',
    'TextureRect',
  ])('%s reads it with some properties only', (type) => {
    const reads = PROPERTIES.map((properties) => readsEarlierRect(controlOf(type, properties)));
    expect(new Set(reads).size).toBe(2);
  });
});
