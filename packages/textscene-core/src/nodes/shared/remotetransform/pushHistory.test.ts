import { describe, expect, it } from 'vitest';
import type { NodePatch } from '../../../r3f/nodePatch';
import { PushHistory } from './pushHistory';

/** A history over `patches`, and a push that puts a patch at a path. */
function historyOf(patches: Map<string, NodePatch>) {
  const history = new PushHistory(patches);
  const push = (path: string, patch: NodePatch) => {
    history.record(path, patches.get(path));
    patches.set(path, patch);
  };
  return { history, push };
}

describe('PushHistory', () => {
  const [stored, first, second] = [{ x: 0 }, { x: 1 }, { x: 2 }];

  it('reads the patch each push left at a path', () => {
    const { history, push } = historyOf(new Map([['A', stored]]));
    push('A', first);
    push('A', second);
    expect([0, 1, 2].map((count) => history.after(count).get('A'))).toEqual([stored, first, second]);
  });

  it('reads no patch at a path before its first push', () => {
    const { history, push } = historyOf(new Map());
    push('A', first);
    expect(history.after(0).get('A')).toBeUndefined();
  });

  it('reads the present patch where no later push moved the node', () => {
    const { history, push } = historyOf(new Map([['B', stored]]));
    push('A', first);
    expect(history.after(0).get('B')).toBe(stored);
    expect(history.after(0).get('C')).toBeUndefined();
  });

  it('keeps a reading when more pushes follow it', () => {
    const { history, push } = historyOf(new Map());
    push('A', first);
    const reading = history.after(history.count);
    push('A', second);
    expect(reading.get('A')).toBe(first);
  });
});
