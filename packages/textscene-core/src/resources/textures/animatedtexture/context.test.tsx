import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it } from 'vitest';
import { AnimatedTextureContext, useAnimatedTexture } from './context';
import { setup } from './animatedTexture.testkit';

it('reads only a mounted player and releases it when the authored slot clears', async () => {
  const { players, player } = setup();
  const absent = renderHook(() => useAnimatedTexture(player.source, false));
  expect(absent.result.current).toBeNull();
  absent.unmount();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AnimatedTextureContext.Provider value={players}>{children}</AnimatedTextureContext.Provider>
  );
  const read = renderHook(({ enabled }) => useAnimatedTexture(enabled ? player.source : null, false), {
    wrapper,
    initialProps: { enabled: true },
  });
  expect(read.result.current).toBe(player);
  read.rerender({ enabled: false });
  expect(read.result.current).toBeNull();
  await Promise.resolve();
  expect(players.mounted.get()).toEqual([]);
  read.unmount();
});
