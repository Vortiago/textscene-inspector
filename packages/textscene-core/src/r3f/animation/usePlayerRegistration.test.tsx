import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { PlayerRegistration } from '../contexts/AnimationTransportContext';
import { usePlayerRegistration } from './usePlayerRegistration';

const WALK: PlayerRegistration = {
  clips: ['walk'],
  durations: { walk: 1 },
  autoplay: 'walk',
  loops: { walk: true },
  speedScale: 1,
};

function mountRegistration(first: PlayerRegistration | null) {
  const unregister = vi.fn();
  const registerPlayer = vi.fn(() => unregister);
  const { rerender, unmount } = renderHook(
    ({ registration }) => usePlayerRegistration(registerPlayer, registration),
    { initialProps: { registration: first } }
  );
  return {
    registerPlayer,
    unregister,
    unmount,
    list: (registration: PlayerRegistration | null) => rerender({ registration }),
  };
}

describe('usePlayerRegistration', () => {
  it('registers the clips, and takes them back on an unmount', () => {
    const { registerPlayer, unregister, unmount } = mountRegistration(WALK);
    expect(registerPlayer).toHaveBeenCalledExactlyOnceWith(WALK);
    expect(unregister).not.toHaveBeenCalled();
    unmount();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('registers nothing for null, and takes the clips back when it turns null', () => {
    const { registerPlayer, unregister, list } = mountRegistration(null);
    expect(registerPlayer).not.toHaveBeenCalled();
    list(WALK);
    list(null);
    expect(registerPlayer).toHaveBeenCalledOnce();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('keeps the registration for an equal one', () => {
    const { registerPlayer, unregister, list } = mountRegistration(WALK);
    list(structuredClone(WALK));
    expect(registerPlayer).toHaveBeenCalledOnce();
    expect(unregister).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<PlayerRegistration>]>([
    ['clip', { clips: ['walk', 'run'] }],
    ['duration', { durations: { walk: 2 } }],
    ['autoplay clip', { autoplay: undefined }],
    ['loop', { loops: { walk: false } }],
    ['speed scale', { speedScale: 2 }],
    ['stop reason', { stopReason: 'It has no tree_root' }],
  ])('registers again for another %s', (_what, change) => {
    const { registerPlayer, unregister, list } = mountRegistration(WALK);
    const next = { ...WALK, ...change };
    list(next);
    expect(registerPlayer).toHaveBeenLastCalledWith(next);
    expect(unregister).toHaveBeenCalledOnce();
  });
});
