import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { AnimationClip, Object3D } from 'three';
import { AnimationDriverProvider, useAnimationDriver } from '../contexts/AnimationDriverContext';
import { usePublishedDriver } from './usePublishedDriver';

const PATH = 'Root/Player';
const object = new Object3D();
const clips = [new AnimationClip('walk', 1, [])];
const bind = () => ({ clips, targets: [object], isStale: () => false });
const DRIVER = { object, clips, hasUnreadClips: false, bind };

type Driver = Parameters<typeof usePublishedDriver>[1];

function mountDriver(first: Driver, path: string | null = PATH) {
  const { result, rerender } = renderHook(
    ({ driver }: { driver: Driver | null }) => ({
      entry: usePublishedDriver(driver ? path : null, driver ?? { ...DRIVER, object: null }),
      published: useAnimationDriver(PATH),
    }),
    {
      initialProps: { driver: first as Driver | null },
      wrapper: ({ children }: { children: ReactNode }) => (
        <AnimationDriverProvider>{children}</AnimationDriverProvider>
      ),
    }
  );
  return { result, publish: (driver: Driver | null) => rerender({ driver }) };
}

describe('usePublishedDriver', () => {
  it.each([true, false])('publishes the entry it gives back, with hasUnreadClips = %s', (hasUnreadClips) => {
    const { result } = mountDriver({ ...DRIVER, hasUnreadClips });
    expect(result.current.entry).toEqual({ ...DRIVER, hasUnreadClips });
    expect(result.current.published).toBe(result.current.entry);
  });

  it.each([
    ['the object loads', { ...DRIVER, object: null }],
    ['it holds a clip', { ...DRIVER, clips: [] }],
  ])('publishes nothing until %s', (_until, waiting) => {
    const { result, publish } = mountDriver(waiting);
    expect(result.current).toEqual({ entry: null, published: null });
    publish(DRIVER);
    expect(result.current.published).toEqual(DRIVER);
  });

  it('gives the entry back though no node path publishes it', () => {
    const { result } = mountDriver(DRIVER, null);
    expect(result.current).toEqual({ entry: DRIVER, published: null });
  });

  it('keeps the entry while its parts stand', () => {
    const { result, publish } = mountDriver(DRIVER);
    const { entry } = result.current;
    publish({ ...DRIVER });
    expect(result.current.entry).toBe(entry);
  });

  it('takes the entry back when the driver goes', () => {
    const { result, publish } = mountDriver(DRIVER);
    publish(null);
    expect(result.current.published).toBeNull();
  });
});
