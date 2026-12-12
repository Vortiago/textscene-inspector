import { describe, expect, it, vi } from 'vitest';
import { ItemListReads } from './itemListReads';
import type { ItemPlacement, LitItemRead } from './itemLightList';

const BASE: ItemPlacement = { lightMask: 1, z: 0, layer: 0, takenLights: null };

/** A registrar that logs each registration and each release, in order. */
function loggedRegistrar() {
  const log: string[] = [];
  const register = vi.fn((placement: ItemPlacement, read: LitItemRead) => {
    const name = `${read}@${placement.takenLights?.join(',') ?? '*'}`;
    log.push(`+${name}`);
    return () => log.push(`-${name}`);
  });
  return { log, register };
}

describe('ItemListReads', () => {
  it('registers a read at the base placement before the cap lists the item', () => {
    const { log, register } = loggedRegistrar();
    new ItemListReads(register, BASE).declare('plain');
    expect(log).toEqual(['+plain@*']);
  });

  it("moves each read to the cap's list, registering the new placement before releasing the old", () => {
    const { log, register } = loggedRegistrar();
    const reads = new ItemListReads(register, BASE);
    reads.declare('plain');
    reads.declare('apart');
    log.length = 0;
    reads.take([2, 0]);
    expect(log).toEqual(['+plain@2,0', '-plain@*', '+apart@2,0', '-apart@*']);
  });

  it("names the placement and id of the cap's list", () => {
    const reads = new ItemListReads(loggedRegistrar().register, BASE);
    reads.take([2, 0]);
    expect(reads.placement).toEqual({ ...BASE, takenLights: [2, 0] });
    expect(reads.id).not.toBe(new ItemListReads(loggedRegistrar().register, BASE).id);
  });

  it('releases a read at the placement it moved to', () => {
    const { log, register } = loggedRegistrar();
    const reads = new ItemListReads(register, BASE);
    const release = reads.declare('plain');
    reads.take([1]);
    log.length = 0;
    release();
    release();
    expect(log).toEqual(['-plain@1']);
  });

  it('moves no read it has released', () => {
    const { log, register } = loggedRegistrar();
    const reads = new ItemListReads(register, BASE);
    reads.declare('plain')();
    log.length = 0;
    reads.take([1]);
    expect(log).toEqual([]);
  });
});
