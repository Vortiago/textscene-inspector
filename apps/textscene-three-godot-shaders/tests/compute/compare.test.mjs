import { describe, expect, it } from 'vitest';
import { wordsHex } from './caseResources.mjs';
import { compareCase, compareCases } from './compare.mjs';

const ORDERED = { name: 'ordered', resources: [], dispatches: [] };
const TICKET = { name: 'ticket', resources: [], dispatches: [], compare: { '0:1': 'multiset' } };

const words = (...values) => wordsHex(values);
const accepted = (outputs) => ({ verdict: { kind: 'accepted' }, outputs });
const answer = (outputs) => ({ hash: 'h', verdict: { kind: 'accepted' }, outputs });

describe('compareCase', () => {
  it('matches equal bytes in order', () => {
    const result = compareCase(
      ORDERED,
      answer({ '0:0': { hex: words(1, 2) } }),
      accepted({ '0:0': words(1, 2) })
    );
    expect(result.matches).toBe(true);
  });

  it('names the first differing word of an ordered output', () => {
    const result = compareCase(
      ORDERED,
      answer({ '0:0': { hex: words(1, 2, 3) } }),
      accepted({ '0:0': words(1, 9, 3) })
    );
    expect(result.mismatch).toEqual({ kind: 'bytes', resource: '0:0', offset: 4, expected: 2, found: 9 });
  });

  it('refuses a swapped result where order is exact', () => {
    const result = compareCase(
      ORDERED,
      answer({ '0:0': { hex: words(1, 2) } }),
      accepted({ '0:0': words(2, 1) })
    );
    expect(result.matches).toBe(false);
  });

  it('accepts a swapped result where the output is a multiset', () => {
    const result = compareCase(
      TICKET,
      answer({ '0:1': { hex: words(1, 2) } }),
      accepted({ '0:1': words(2, 1) })
    );
    expect(result.matches).toBe(true);
  });

  it('refuses a duplicate that replaces a missing word in a multiset', () => {
    const result = compareCase(
      TICKET,
      answer({ '0:1': { hex: words(1, 2, 2) } }),
      accepted({ '0:1': words(1, 1, 2) })
    );
    expect(result.mismatch).toEqual({ kind: 'multiset', resource: '0:1', expected: 2, found: 1 });
  });

  const FLOATS = { name: 'floats', resources: [], dispatches: [], compare: { '0:0': { ulps: 2 } } };
  const floats = (...values) => Buffer.from(new Uint8Array(new Float32Array(values).buffer)).toString('hex');

  it('accepts floats within the allowed units in the last place', () => {
    const near = new Float32Array([1]);
    new Uint32Array(near.buffer)[0] += 2;
    const result = compareCase(
      FLOATS,
      answer({ '0:0': { hex: floats(1) } }),
      accepted({ '0:0': floats(near[0]) })
    );
    expect(result.matches).toBe(true);
  });

  it('names the first float past the allowed units in the last place', () => {
    const result = compareCase(
      FLOATS,
      answer({ '0:0': { hex: floats(1, 2) } }),
      accepted({ '0:0': floats(1, 2.001) })
    );
    expect(result.mismatch).toMatchObject({ kind: 'floats', resource: '0:0', offset: 4, expected: 2 });
  });

  it('accepts floats within an absolute error past the units in the last place', () => {
    const LOOSE = { ...FLOATS, compare: { '0:0': { absolute: 0.01 } } };
    const result = compareCase(
      LOOSE,
      answer({ '0:0': { hex: floats(2) } }),
      accepted({ '0:0': floats(2.005) })
    );
    expect(result.matches).toBe(true);
  });

  it('fails a NaN against a number', () => {
    const result = compareCase(
      FLOATS,
      answer({ '0:0': { hex: floats(1) } }),
      accepted({ '0:0': floats(NaN) })
    );
    expect(result.mismatch).toMatchObject({ kind: 'floats', offset: 0 });
  });

  it('accepts a NaN against a number where the entry allows it', () => {
    const NAN_ALLOWED = { ...FLOATS, compare: { '0:0': { ulps: 2, nanAgainstNumber: true } } };
    const result = compareCase(
      NAN_ALLOWED,
      answer({ '0:0': { hex: floats(NaN) } }),
      accepted({ '0:0': floats(1) })
    );
    expect(result.matches).toBe(true);
  });

  it('accepts any words of an unbounded output', () => {
    const UNBOUNDED = { name: 'unbounded', resources: [], dispatches: [], compare: { '0:0': 'unbounded' } };
    const result = compareCase(
      UNBOUNDED,
      answer({ '0:0': { hex: words(0) } }),
      accepted({ '0:0': words(1) })
    );
    expect(result.matches).toBe(true);
  });

  const CHANNELS = { name: 'channels', resources: [], dispatches: [], compare: { '0:0': { steps: 1 } } };

  it('accepts a byte channel one step away', () => {
    const result = compareCase(CHANNELS, answer({ '0:0': { hex: '1270' } }), accepted({ '0:0': '1371' }));
    expect(result.matches).toBe(true);
  });

  it('names the first byte channel past the allowed steps', () => {
    const result = compareCase(CHANNELS, answer({ '0:0': { hex: '1270' } }), accepted({ '0:0': '1272' }));
    expect(result.mismatch).toEqual({
      kind: 'channels',
      resource: '0:0',
      offset: 1,
      expected: 0x70,
      found: 0x72,
    });
  });

  it('compares a large output by its hash', () => {
    const hashed = { byteLength: 8, sha256: 'ab' };
    const result = compareCase(ORDERED, answer({ '0:0': hashed }), accepted({ '0:0': words(1, 2) }));
    expect(result.mismatch.kind).toBe('hash');
  });

  it('refuses an output of another length', () => {
    const result = compareCase(
      ORDERED,
      answer({ '0:0': { hex: words(1, 2) } }),
      accepted({ '0:0': words(1) })
    );
    expect(result.mismatch).toEqual({ kind: 'length', resource: '0:0', expected: 8, found: 4 });
  });

  it('refuses a missing binding', () => {
    const result = compareCase(ORDERED, answer({ '0:0': { hex: words(1) } }), accepted({ '0:1': words(1) }));
    expect(result.mismatch).toEqual({ kind: 'missing output', resource: '0:0' });
  });

  it('refuses an acceptance where Godot refuses', () => {
    const refused = { hash: 'h', verdict: { kind: 'compile error', message: 'x' }, outputs: {} };
    const result = compareCase(ORDERED, refused, accepted({}));
    expect(result.mismatch).toEqual({ kind: 'verdict', expected: 'compile error', found: 'accepted' });
  });

  it('refuses a refusal where Godot accepts', () => {
    const result = compareCase(ORDERED, answer({}), {
      verdict: { kind: 'file error', message: 'x' },
      outputs: {},
    });
    expect(result.mismatch).toEqual({ kind: 'verdict', expected: 'accepted', found: 'file error' });
  });
});

describe('compareCases', () => {
  const run = () => accepted({});

  it('reports a case Godot never recorded', async () => {
    const [result] = await compareCases([ORDERED], { cases: {} }, run, () => 'h');
    expect(result.mismatch).toEqual({ kind: 'missing answer' });
  });

  it('reports an answer recorded for another input', async () => {
    const [result] = await compareCases([ORDERED], { cases: { ordered: answer({}) } }, run, () => 'changed');
    expect(result.mismatch).toEqual({ kind: 'stale answer' });
  });
});
