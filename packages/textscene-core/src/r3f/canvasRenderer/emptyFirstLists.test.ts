import { describe, expect, it } from 'vitest';
import type { RootState } from '@react-three/fiber';
import { emptyFirstLists } from './emptyFirstLists';

/** The current state of a store, and the first one, whose lists it still shares. */
function sharedLists(interaction: unknown[] = [], subscribers: unknown[] = []) {
  const first = { interaction, subscribers };
  const current = { ...first };
  return { first, current, state: { get: () => ({ internal: current }) } as unknown as RootState };
}

describe('emptyFirstLists', () => {
  it('moves the clickable objects and the frame callbacks out of the first state', () => {
    const [clickable, callback] = [{}, {}];
    const { first, current, state } = sharedLists([clickable], [callback]);
    emptyFirstLists(state);
    expect(first).toEqual({ interaction: [], subscribers: [] });
    expect([current.interaction[0], current.subscribers[0]]).toEqual([clickable, callback]);
  });

  it('keeps what a canvas mounts later out of the first state (edge case)', () => {
    const { first, current, state } = sharedLists();
    emptyFirstLists(state);
    current.interaction.push({});
    expect(first.interaction).toEqual([]);
  });

  it('keeps the current lists when a canvas mounts a second time (edge case)', () => {
    const clickable = {};
    const { current, state } = sharedLists([clickable]);
    emptyFirstLists(state);
    emptyFirstLists(state);
    expect(current.interaction).toEqual([clickable]);
  });
});
