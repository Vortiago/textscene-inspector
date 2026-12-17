import { describe, expect, it } from 'vitest';
import { isClickTravel } from './clickTravel';

describe('isClickTravel', () => {
  const press = { clientX: 10, clientY: 10 };

  it('holds a release within the travel a click', () => {
    expect(isClickTravel(press, { clientX: 18, clientY: 10 }, 8)).toBe(true);
  });

  it('holds a release past the travel a drag', () => {
    expect(isClickTravel(press, { clientX: 16, clientY: 16 }, 8)).toBe(false);
  });

  it('holds a release in place a click', () => {
    expect(isClickTravel(press, press, 8)).toBe(true);
  });
});
