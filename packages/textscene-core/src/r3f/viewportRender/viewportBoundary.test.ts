import { describe, it, expect } from 'vitest';
import { isEmbeddedWindow, isSubViewport, isViewportBoundary } from './viewportBoundary';

describe('a window is a viewport boundary', () => {
  it.each(['Window', 'Popup', 'PopupPanel'])('hands a %s’s children to its own viewport', (type) => {
    expect(isViewportBoundary(type)).toBe(true);
    expect(isEmbeddedWindow(type)).toBe(true);
  });

  it('shows only a SubViewport through a SubViewportContainer (`subviewport_container.cpp:134-145`)', () => {
    expect(isSubViewport('SubViewport')).toBe(true);
    expect(isSubViewport('Window')).toBe(false);
  });

  it('leaves a SubViewport out of the embedded windows', () => {
    expect(isEmbeddedWindow('SubViewport')).toBe(false);
  });
});
