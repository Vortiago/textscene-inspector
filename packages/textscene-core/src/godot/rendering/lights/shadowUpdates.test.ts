import { describe, expect, it } from 'vitest';
import { ShadowUpdates } from './shadowUpdates.js';

describe('positional shadow updates', () => {
  it('limits the first draw after a change and fills the slot on the next one', () => {
    const light = new ShadowUpdates();
    light.invalidate();
    light.visit(1);
    expect(light.advance()).toBe(true);
    expect(light.version).toBe(1);
    light.visit(2);
    expect(light.advance()).toBe(false);
    expect(light.version).toBe(2);
    expect(light.pending).toBe(false);
    expect(light.advance()).toBe(false);
    expect(light.version).toBe(2);
  });

  it('keeps culling a moving caster until it stops, coalescing changes before the next visible draw', () => {
    const light = new ShadowUpdates();
    for (let frame = 1; frame <= 4; frame++) {
      light.invalidate();
      light.invalidate();
      light.visit(frame);
      expect(light.advance()).toBe(true);
    }
    expect(light.version).toBe(4);
    light.visit(5);
    expect(light.advance()).toBe(false);
    expect(light.pending).toBe(false);
  });

  it('finishes the map for the second view, then draws full maps for the next 60 frames', () => {
    const light = new ShadowUpdates();
    light.invalidate();
    light.visit(10);
    expect(light.advance()).toBe(true);
    light.visit(10);
    expect(light.advance()).toBe(false);
    light.visit(69);
    light.invalidate();
    expect(light.advance()).toBe(false);
    expect(light.pending).toBe(false);
    light.visit(70);
    light.invalidate();
    expect(light.advance()).toBe(true);
  });

  it('keeps a full draw pending for a new light that misses the camera', () => {
    const light = new ShadowUpdates();
    light.visit(1);
    light.visit(2);
    expect(light.version).toBe(0);
    expect(light.pending).toBe(true);
    expect(light.advance()).toBe(false);
    expect(light.version).toBe(1);
  });
});
