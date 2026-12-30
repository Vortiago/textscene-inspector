import type { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PixelSnapProvider } from '../contexts/PixelSnapContext';
import { useDrawnSpritePlacement } from './useDrawnSpritePlacement';

const PLACEMENT = { centered: true, offset: { x: 0, y: 0 }, flip_h: false, flip_v: false };
const FRAME = { width: 47, height: 48 };

function drawnPlacement(transforms: boolean, props = PLACEMENT, frame = FRAME) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PixelSnapProvider transforms={transforms} vertices viewportSize={{ x: 64, y: 64 }}>
      {children}
    </PixelSnapProvider>
  );
  return renderHook(() => useDrawnSpritePlacement(props, frame), { wrapper }).result.current;
}

describe('useDrawnSpritePlacement', () => {
  it('starts the rect on a whole pixel where the transforms snap', () => {
    expect(drawnPlacement(true)).toEqual({ ...PLACEMENT, centered: false, offset: { x: -23, y: -24 } });
  });

  it('keeps the placement where only the vertices snap', () => {
    expect(drawnPlacement(false)).toBe(PLACEMENT);
  });

  it('places a frame of no size at its offset', () => {
    const props = { ...PLACEMENT, offset: { x: 0.5, y: 0.4 } };
    expect(drawnPlacement(true, props, { width: 0, height: 0 }).offset).toEqual({ x: 1, y: 0 });
  });
});
