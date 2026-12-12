import { describe, expect, it, vi } from 'vitest';
import { SharedCompiles } from './sharedCompiles';

describe('SharedCompiles', () => {
  it('makes one value for two holders of a key', () => {
    const compiles = new SharedCompiles<object>();
    const make = vi.fn(() => ({}));

    const first = compiles.hold('a', make, () => {});
    const second = compiles.hold('a', make, () => {});

    expect(second.value).toBe(first.value);
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('disposes the value only when its last holder lets go', () => {
    const compiles = new SharedCompiles<object>();
    const dispose = vi.fn();
    const first = compiles.hold('a', () => ({}), dispose);
    const second = compiles.hold('a', () => ({}), dispose);

    first.release();
    expect(dispose).not.toHaveBeenCalled();
    second.release();

    expect(dispose).toHaveBeenCalledWith(first.value);
  });

  it('makes a new value after the last holder lets go (edge case)', () => {
    const compiles = new SharedCompiles<object>();
    const first = compiles.hold(
      'a',
      () => ({}),
      () => {}
    );
    first.release();

    expect(
      compiles.hold(
        'a',
        () => ({}),
        () => {}
      ).value
    ).not.toBe(first.value);
  });

  it('counts a second release of one hold once (error case)', () => {
    const compiles = new SharedCompiles<object>();
    const dispose = vi.fn();
    const first = compiles.hold('a', () => ({}), dispose);
    compiles.hold('a', () => ({}), dispose);

    first.release();
    first.release();

    expect(dispose).not.toHaveBeenCalled();
  });
});
