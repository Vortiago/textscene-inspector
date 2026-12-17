import { describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { createExternalStore } from '@textscene/utils/externalStore';
import { SelectionMarkerLayer } from './SelectionMarkerLayer';
import type { SelectionMarker2D } from './selectionMarker2D';

const VIEW = { pan: { x: 100, y: 50 }, zoom: 2 };

function mountLayer() {
  const marker = createExternalStore<SelectionMarker2D | null>(null);
  render(<SelectionMarkerLayer marker={marker} view={VIEW} />);
  return marker;
}

describe('SelectionMarkerLayer', () => {
  it('draws no marker while nothing is selected', () => {
    mountLayer();

    expect(screen.queryByTestId('canvas-2d-selection')).toBeNull();
  });

  it('draws the frame through the shown view', () => {
    const marker = mountLayer();

    act(() =>
      marker.set({
        kind: 'box',
        corners: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 5 },
          { x: 0, y: 5 },
        ],
        isLocked: false,
      })
    );

    const box = screen.getByTestId('canvas-2d-selection').querySelector('[data-kind="box"]')!;
    const lines = [...box.querySelectorAll('line')].map((line) =>
      ['x1', 'y1', 'x2', 'y2'].map((name) => Number(line.getAttribute(name)))
    );
    expect(lines).toEqual([
      [100, 50, 120, 50],
      [120, 50, 120, 60],
      [120, 60, 100, 60],
      [100, 60, 100, 50],
    ]);
    expect(box.getAttribute('stroke')).toBe('rgba(255, 153, 102, 0.7)');
  });

  it('draws a locked item frame in grey', () => {
    const marker = mountLayer();

    act(() => marker.set({ kind: 'box', corners: [{ x: 0, y: 0 }], isLocked: true }));

    const box = screen.getByTestId('canvas-2d-selection').querySelector('[data-kind="box"]')!;
    expect(box.getAttribute('stroke')).toBe('rgba(179, 179, 179, 0.7)');
  });

  it('draws the position icon centred on the origin and turned with the item', () => {
    const marker = mountLayer();

    act(() => marker.set({ kind: 'position', origin: { x: 10, y: 20 }, angle: Math.PI / 2 }));

    const icon = screen.getByTestId('canvas-2d-selection').querySelector('[data-kind="position"]')!;
    expect(icon.getAttribute('transform')).toBe('translate(120 90) rotate(90) translate(-8 -8)');
  });
});
