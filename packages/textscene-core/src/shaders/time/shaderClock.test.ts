import { describe, expect, it } from 'vitest';
import { ShaderClock } from './shaderClock.js';

describe('ShaderClock', () => {
  it('starts at 0 and adds each frame step before the frame draws', () => {
    const clock = new ShaderClock();
    expect(clock.time).toBe(0);
    expect(clock.advance(0.25)).toBe(0.25);
    expect(clock.advance(0.5)).toBe(0.75);
  });

  it("takes the sum modulo Godot's default rollover of 3600 s", () => {
    const clock = new ShaderClock();
    clock.set(3599.75);
    expect(clock.advance(0.5)).toBe(0.25);
  });

  it("takes the sum modulo the project's rollover", () => {
    const clock = new ShaderClock(10);
    expect(clock.advance(12.5)).toBe(2.5);
  });

  it('keeps the double sum, as Godot keeps `time` in a double', () => {
    const clock = new ShaderClock();
    for (let frame = 0; frame < 3; frame += 1) clock.advance(0.1);
    expect(clock.time).toBe(0.1 + 0.1 + 0.1);
  });
});
