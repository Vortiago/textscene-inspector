import { describe, expect, it, vi } from 'vitest';
import { ProfileHooks } from './profileHooks.js';

describe('ProfileHooks', () => {
  it('forwards arguments, receiver and result, then restores an own method', () => {
    const owner = {
      value: 2,
      read(n: number) {
        return this.value + n;
      },
    };
    const original = owner.read;
    const hooks = new ProfileHooks();
    hooks.wrap(owner, 'read', function (this: typeof owner, n) {
      return this.value * n;
    });
    expect(owner.read(3)).toBe(6);
    hooks.stop();
    hooks.stop();
    expect(owner.read).toBe(original);
    expect(owner.read(3)).toBe(5);
  });

  it('does not add a method to a context without one', () => {
    const hooks = new ProfileHooks();
    const owner: { read?: () => void } = {};
    hooks.wrap(owner, 'read', vi.fn());
    expect(Object.hasOwn(owner, 'read')).toBe(false);
    hooks.stop();
    expect(owner.read).toBeUndefined();
  });

  it('passes an error through and restores an inherited method', () => {
    const original = { read: () => 3 };
    const owner = Object.create(original) as typeof original;
    const hooks = new ProfileHooks();
    hooks.wrap(owner, 'read', () => {
      throw new Error('compile failed');
    });
    expect(() => owner.read()).toThrow('compile failed');
    hooks.stop();
    expect(Object.hasOwn(owner, 'read')).toBe(false);
    expect(owner.read).toBe(original.read);
  });

  it('leaves a later wrapper in place and removes the stopped hook when restored', () => {
    const original = { read: vi.fn(() => 3) };
    const owner = Object.create(original) as { read: () => number };
    const hooks = new ProfileHooks();
    const listener = vi.fn(() => 4);
    hooks.wrap(owner, 'read', listener);
    const installed = owner.read;
    const later = () => installed() + 2;
    owner.read = later;
    hooks.stop();
    expect(owner.read()).toBe(5);
    expect(owner.read).toBe(later);
    owner.read = installed;
    expect(owner.read()).toBe(3);
    expect(owner.read).toBe(original.read);
    expect(listener).not.toHaveBeenCalled();
  });
});
