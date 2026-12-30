import { renderHook } from '@testing-library/react';
import { Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AnimationDriverEntry } from '../../contexts/AnimationDriverContext';
import { useClipRig } from './useClipRig';

const driverOf = () => ({
  object: new Object3D(),
  clips: [],
  hasUnreadClips: false,
  bind: vi.fn<AnimationDriverEntry['bind']>(() => ({ clips: [], targets: [], isStale: () => false })),
});

describe('useClipRig', () => {
  it('binds the clips of the driver less the root motion track of the mixer', () => {
    const driver = driverOf();
    const { result } = renderHook(() => useClipRig(driver, 'Skeleton3D:Hip'));
    expect(result.current!.object).toBe(driver.object);
    result.current!.bind();
    expect(driver.bind).toHaveBeenCalledExactlyOnceWith('Skeleton3D:Hip');
  });

  it('is null without a driver', () => {
    expect(renderHook(() => useClipRig(null, 'Box')).result.current).toBeNull();
  });

  it('is a new rig only for another driver or another track', () => {
    const [first, second] = [driverOf(), driverOf()];
    const { result, rerender } = renderHook(({ driver, track }) => useClipRig(driver, track), {
      initialProps: { driver: first, track: 'Box' },
    });
    const rig = result.current;
    rerender({ driver: first, track: 'Box' });
    expect(result.current).toBe(rig);
    rerender({ driver: first, track: 'Box/Lid' });
    expect(result.current).not.toBe(rig);
    rerender({ driver: second, track: 'Box/Lid' });
    result.current!.bind();
    expect(second.bind).toHaveBeenCalledExactlyOnceWith('Box/Lid');
    expect(first.bind).not.toHaveBeenCalled();
  });
});
