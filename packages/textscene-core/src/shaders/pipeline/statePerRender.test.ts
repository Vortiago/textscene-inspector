import { describe, expect, it, vi } from 'vitest';
import { StatePerRender } from './statePerRender';

describe('StatePerRender', () => {
  it('keeps nested renders apart from a direct write inside a render', () => {
    const rows = new StatePerRender(() => ({}));
    const outer = rows.now(1);
    rows.enter();
    expect(rows.now(1)).not.toBe(outer);
    rows.leave();
    expect(rows.now(1)).toBe(outer);
  });

  it('returns only the state of the level the render just left', () => {
    const views = new StatePerRender(() => ({}));
    const root = views.now();
    views.enter();
    const nested = views.now(1);
    expect(views.leave(1)).toBe(nested);
    expect(views.now()).toBe(root);
  });

  it('leaves an unused slot empty', () => {
    let count = 0;
    const views = new StatePerRender(() => ++count);
    views.enter();
    expect(views.leave()).toBeUndefined();
    expect(count).toBe(0);
  });

  it('gives a render inside a render a state of its own, and the outer one its state after it', () => {
    const drawn = new StatePerRender(() => ({ name: 'nothing' }));
    drawn.now().name = 'a quad';
    drawn.enter();
    const inside = drawn.now().name;
    drawn.leave();
    expect([inside, drawn.now().name]).toEqual(['nothing', 'a quad']);
  });

  it('makes one state for each depth, however many renders there are', () => {
    const emptyState = vi.fn(() => ({}));
    const drawn = new StatePerRender(emptyState);
    for (let render = 0; render < 3; render++) {
      drawn.enter();
      drawn.now();
      drawn.leave();
    }
    expect(emptyState).toHaveBeenCalledOnce();
  });

  it('gives the next render the state as the last one of its depth left it (edge case)', () => {
    const drawn = new StatePerRender(() => ({ name: 'nothing' }));
    drawn.enter();
    drawn.now().name = 'a quad';
    drawn.leave();
    drawn.enter();
    expect(drawn.now().name).toBe('a quad');
  });
});
