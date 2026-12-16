// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { collectGarbage } from './collectGarbage.testkit';

describe('collectGarbage', () => {
  it('clears a reference to an object nothing holds', async () => {
    const ref = new WeakRef({ table: new Array(1000).fill(0) });

    await collectGarbage([ref]);

    expect(ref.deref()).toBeUndefined();
  });

  it('returns while a held object stays, so the caller sees the leak', async () => {
    const held = { table: [1] };
    const ref = new WeakRef(held);

    await collectGarbage([ref]);

    expect(ref.deref()).toBe(held);
  });
});
