import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { nextWrite } from '../writeOrder';
import type { ReactNode } from 'react';
import { createPushStoreContext } from './pushStore';
import { newPushStore } from './pushStore.testkit';

describe('a push store', () => {
  it('hands a pushed value to every listener of that key, and to no other key', () => {
    const store = newPushStore<number[]>();
    const first = vi.fn();
    const second = vi.fn();
    const other = vi.fn();
    store.subscribe('a', first);
    store.subscribe('a', second);
    store.subscribe('b', other);

    store.set('a', [1]);

    expect(first).toHaveBeenCalledWith([1]);
    expect(second).toHaveBeenCalledWith([1]);
    expect(other).not.toHaveBeenCalled();
  });

  it('hands the pushed value to a listener that subscribes later', () => {
    const store = newPushStore<number[]>();
    store.set('a', [1]);
    const late = vi.fn();

    store.subscribe('a', late);

    expect(late).toHaveBeenCalledWith([1]);
  });

  it('releases with null, which listeners see and later listeners do not get', () => {
    const store = newPushStore<number[]>();
    const listener = vi.fn();
    const late = vi.fn();
    store.subscribe('a', listener);
    store.set('a', [1]);

    store.set('a', null);
    store.subscribe('a', late);

    expect(listener).toHaveBeenLastCalledWith(null);
    expect(late).not.toHaveBeenCalled();
  });

  it('stops pushing to a listener that unsubscribed, and keeps the others', () => {
    const store = newPushStore<number[]>();
    const gone = vi.fn();
    const kept = vi.fn();
    const unsubscribe = store.subscribe('a', gone);
    store.subscribe('a', kept);

    unsubscribe();
    store.set('a', [1]);

    expect(gone).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledWith([1]);
  });

  it('lets a stale unsubscribe leave a listener that subscribed after it (edge case)', () => {
    const store = newPushStore<number[]>();
    const stale = vi.fn();
    const current = vi.fn();
    const unsubscribeStale = store.subscribe('a', stale);
    store.subscribe('a', current);

    unsubscribeStale();
    unsubscribeStale();
    store.set('a', [1]);

    expect(current).toHaveBeenCalledWith([1]);
  });
});

describe('a key that several drivers write', () => {
  const [FIRST, SECOND, THIRD] = [{}, {}, {}];

  function stage() {
    const store = newPushStore<string>();
    const seen: (string | null)[] = [];
    store.subscribe('a', (value) => seen.push(value));
    return { store, seen };
  }

  it('is covered for each driver but the one that shows', () => {
    const { store } = stage();
    const covered = () => [FIRST, SECOND, THIRD].map((driver) => store.isCovered('a', driver));
    expect(covered()).toEqual([false, false, false]);
    store.set('a', 'first', FIRST);
    store.set('a', 'second', SECOND);
    expect(covered()).toEqual([true, false, true]);
    store.set('a', null, SECOND);
    expect(covered()).toEqual([false, true, true]);
  });

  it('shows the value of the driver that wrote last, and goes back in that order', () => {
    const { store, seen } = stage();
    store.set('a', 'first', FIRST);
    store.set('a', 'second', SECOND);
    store.set('a', 'third', THIRD);
    store.set('a', null, THIRD);
    store.set('a', null, SECOND);
    store.set('a', null, FIRST);
    expect(seen).toEqual(['first', 'second', 'third', 'second', 'first', null]);
  });

  it('shows a driver that writes again over the one that wrote after it', () => {
    const { store, seen } = stage();
    store.set('a', 'first', FIRST);
    store.set('a', 'second', SECOND);
    store.set('a', 'again', FIRST);
    store.set('a', null, FIRST);
    expect(seen).toEqual(['first', 'second', 'again', 'second']);
  });

  it('tells nobody of a release by a driver that the key does not show', () => {
    const { store, seen } = stage();
    store.set('a', 'first', FIRST);
    store.set('a', 'second', SECOND);
    store.set('a', null, FIRST);
    store.set('a', null, THIRD);
    store.set('a', null, SECOND);
    expect(seen).toEqual(['first', 'second', null]);
  });

  it('holds a value under the one that the key shows', () => {
    const { store, seen } = stage();
    store.set('a', 'first', FIRST);
    store.set('a', 'second', SECOND);
    store.hold('a', 'held', FIRST, 0);
    expect(seen).toEqual(['first', 'second']);
    store.set('a', null, SECOND);
    expect(seen).toEqual(['first', 'second', 'held']);
  });

  it('holds a new key at the place that its driver gives it', () => {
    const { store, seen } = stage();
    store.hold('a', 'first', FIRST, 1);
    store.hold('a', 'third', THIRD, 3);
    store.hold('a', 'second', SECOND, 2);
    expect(seen).toEqual(['first', 'third']);
    for (const driver of [THIRD, SECOND, FIRST]) store.set('a', null, driver);
    expect(seen).toEqual(['first', 'third', 'second', 'first', null]);
  });

  it('gives the place of the last write of the driver that a key shows', () => {
    const { store } = stage();
    store.set('a', 'first', FIRST);
    const first = store.writtenAt('a');
    const between = nextWrite();
    store.set('a', 'second', SECOND);
    expect([first < between, store.writtenAt('a') > between]).toEqual([true, true]);
    store.hold('a', 'held', FIRST, 0);
    store.set('a', null, SECOND);
    expect(store.writtenAt('a')).toBe(first);
    store.set('a', null, FIRST);
    expect(store.writtenAt('a')).toBe(0);
  });

  it('gives each key a place of its own', () => {
    const { store } = stage();
    store.set('a', 'first', FIRST);
    const first = store.writtenAt('a');
    store.set('b', 'later', FIRST);
    expect([store.writtenAt('a'), store.writtenAt('b') > first]).toEqual([first, true]);
    store.hold('c', 'held', FIRST, first);
    expect(store.writtenAt('c')).toBe(first);
  });

  it('sets a value at its own place, below the drivers that wrote after it', () => {
    const { store, seen } = stage();
    const place = nextWrite();
    store.set('a', 'second', SECOND);
    store.set('a', 'first', FIRST, place);
    expect(store.isCovered('a', FIRST)).toBe(true);
    store.set('a', null, SECOND);
    expect([seen.at(-1), store.writtenAt('a')]).toEqual(['first', place]);
  });

  it('leaves a driver at its place where it sets a value at an older one', () => {
    const { store, seen } = stage();
    const place = nextWrite();
    store.set('a', 'second', SECOND);
    store.set('a', 'first', FIRST);
    store.set('a', 'again', FIRST, place);
    expect(seen.at(-1)).toBe('again');
  });

  it('shows a held value at once on a free key, and where its driver is shown', () => {
    const { store, seen } = stage();
    store.hold('a', 'first', FIRST, 0);
    store.hold('a', 'next', FIRST, 0);
    expect(seen).toEqual(['first', 'next']);
  });
});

describe('createPushStoreContext', () => {
  const { Provider, useStore } = createPushStoreContext<string>('TestPushContext');

  it('is a store that reaches no one outside a provider, and never throws', () => {
    const { result } = renderHook(useStore);

    expect(() => result.current.set('a', 'x')).not.toThrow();
    const late = vi.fn();
    result.current.subscribe('a', late);
    expect(late).not.toHaveBeenCalled();
  });

  it('gives every reader below a provider the same store', () => {
    const wrapper = ({ children }: { children: ReactNode }) => <Provider>{children}</Provider>;
    const { result } = renderHook(() => [useStore(), useStore()] as const, { wrapper });
    const listener = vi.fn();

    result.current[0].subscribe('a', listener);
    result.current[1].set('a', 'x');

    expect(listener).toHaveBeenCalledWith('x');
  });
});
