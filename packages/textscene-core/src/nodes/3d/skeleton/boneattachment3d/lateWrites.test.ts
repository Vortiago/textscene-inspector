import { describe, expect, it } from 'vitest';
import { LateWrites } from './lateWrites';

const covering =
  (...keys: string[]) =>
  (key: string) =>
    keys.includes(key);

describe('LateWrites', () => {
  it('puts what follows a covered pose behind, and nothing else', () => {
    const late = new LateWrites();
    late.queue('ToT', 'A');
    late.queue('ToU', 'C');
    late.begin(covering('A'));
    late.write('ToT', 'T');
    late.write('ToU', 'U');
    expect(['T', 'U', 'absent'].map((key) => late.isBehind(key))).toEqual([true, false, false]);
  });

  it('asks at the write whether the source is covered, and not as it queues the writer', () => {
    const late = new LateWrites();
    late.begin(covering('A'));
    late.queue('ToT', 'A');
    late.begin(covering());
    late.write('ToT', 'T');
    expect(late.isBehind('T')).toBe(false);
  });

  it('passes a pose that shows on through a key that was covered until now', () => {
    const late = new LateWrites();
    late.begin(covering('T', 'U'));
    late.pass('A', 'T');
    late.pass('T', 'U');
    expect(late.isBehind('U')).toBe(false);
  });

  it('goes by the last of two sources that move one key', () => {
    const late = new LateWrites();
    late.begin(covering('A', 'T', 'U'));
    const seen = ['A', 'C', 'A'].map((source) => {
      late.pass(source, 'T');
      late.pass('T', 'U');
      return ['T', 'U'].map((key) => late.isBehind(key));
    });
    expect(seen).toEqual([
      [true, true],
      [false, false],
      [true, true],
    ]);
  });

  it('forgets what was behind when the next writes begin, also outside a hold', () => {
    const late = new LateWrites();
    late.begin(covering('A'));
    late.pass('A', 'T');
    late.begin();
    expect(late.isBehind('T')).toBe(false);
    late.pass('A', 'T');
    expect(late.isBehind('T')).toBe(false);
  });

  it('knows nothing of a writer that no pose queued', () => {
    const late = new LateWrites();
    late.begin(covering('A'));
    late.write('ToT', 'T');
    expect(late.isBehind('T')).toBe(false);
  });
});
