import { describe, expect, it } from 'vitest';
import { hasLanded, type Openings } from './openings';

const LEVEL = 'res://level.tscn';
const openings: Openings = {
  scene: LEVEL,
  cameras: new Map([
    ['Camera3D', 'landed'],
    ['Camera2D', 'opening'],
  ]),
};

describe('hasLanded', () => {
  it('holds for a camera whose opening of the scene landed', () => {
    expect(hasLanded(openings, LEVEL, 'Camera3D')).toBe(true);
  });

  it('does not hold while the opening is under way', () => {
    expect(hasLanded(openings, LEVEL, 'Camera2D')).toBe(false);
  });

  it('does not hold for another scene', () => {
    expect(hasLanded(openings, 'res://menu.tscn', 'Camera3D')).toBe(false);
  });
});
