import { describe, expect, it } from 'vitest';
import '../index';
import { controlComponentRegistry } from '../ControlComponentRegistry';
import { parseBareNode } from '../testing/probeScene';
import { AutowrapMode } from '../../../godot/text/textServerEnums';
import { LineEditExpandMode, ScrollMode } from '../../../godot/scene/gui';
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
];

function controlOf(type: string, properties: object): SolveNode {
  const child = themedControl('Probe/Child', 'Control', { customMinimumSize: { x: 80, y: 300 } });
  const own = { ...parseBareNode(type).properties, ...properties };
  return themedControl('Probe', type, own, { children: [child], textureSlots: { right_icon: ICON_SIZE } });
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
  const rect = Object.defineProperties({}, { x: side(0), y: side(0), w: side(40), h: side(20) });
  const rectOf = () => rect as { x: number; y: number; w: number; h: number };
  const ctx = createSolveContext(THEME, measureText, { tentativeRect: rectOf, loadedRect: rectOf });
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

  it.each(['Button', 'Label', 'LineEdit', 'OptionButton', 'ScrollContainer'])(
    '%s reads it with some properties only',
    (type) => {
      const reads = PROPERTIES.map((properties) => readsEarlierRect(controlOf(type, properties)));
      expect(new Set(reads).size).toBe(2);
    }
  );
});
