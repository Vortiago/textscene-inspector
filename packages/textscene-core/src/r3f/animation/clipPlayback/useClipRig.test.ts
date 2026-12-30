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

  const renderRig = (driver: ReturnType<typeof driverOf>, track: string) =>
    renderHook((props) => useClipRig(props.driver, props.track), { initialProps: { driver, track } });

  it('stays the same rig for the same driver and track', () => {
    const driver = driverOf();
    const { result, rerender } = renderRig(driver, 'Box');
    const rig = result.current;
    rerender({ driver, track: 'Box' });
    expect(result.current).toBe(rig);
  });

  it('binds the clips less another track once it is given one', () => {
    const driver = driverOf();
    const { result, rerender } = renderRig(driver, 'Box');
    rerender({ driver, track: 'Box/Lid' });
    result.current!.bind();
    expect(driver.bind).toHaveBeenCalledExactlyOnceWith('Box/Lid');
  });

  it('binds the clips of another driver once it is given one', () => {
    const [first, second] = [driverOf(), driverOf()];
    const { result, rerender } = renderRig(first, 'Box');
    rerender({ driver: second, track: 'Box' });
    result.current!.bind();
    expect(second.bind).toHaveBeenCalledExactlyOnceWith('Box');
    expect(first.bind).not.toHaveBeenCalled();
  });
});
