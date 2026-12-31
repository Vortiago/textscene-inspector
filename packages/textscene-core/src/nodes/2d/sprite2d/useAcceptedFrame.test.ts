import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useAcceptedFrame } from './useAcceptedFrame';

/** What the hook gives for each push in turn, on a sheet of 4 unless the push names another count. */
function acceptedOf(...pushes: [pushed: number | null, count?: number][]): (number | null)[] {
  const { result, rerender } = renderHook(
    ({ push: [pushed, count = 4] }) => useAcceptedFrame(pushed, count),
    {
      initialProps: { push: pushes[0]! },
    }
  );
  return pushes.map((push) => {
    rerender({ push });
    return result.current;
  });
}

describe('useAcceptedFrame', () => {
  it('takes each frame on the sheet, and releases it', () => {
    expect(acceptedOf([0], [3], [null])).toEqual([0, 3, null]);
  });

  it.each([4, 7, -1])('holds the frame it took while the track pushes %i', (refused) => {
    expect(acceptedOf([2], [refused])).toEqual([2, 2]);
  });

  it('is null while the sheet took no frame', () => {
    expect(acceptedOf([7], [2], [null], [7])).toEqual([null, 2, null, null]);
  });

  it('goes to frame 0 where the sheet shrinks below the frame it took', () => {
    expect(acceptedOf([6, 8], [6, 4])).toEqual([6, 0]);
  });
});
