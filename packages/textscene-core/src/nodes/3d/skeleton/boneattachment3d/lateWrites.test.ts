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
    late.begin(covering('A', 'T'));
    late.write('ToT', 'T');
    late.pass('T', 'U');
    expect(['T', 'U'].map((key) => late.isBehind(key))).toEqual([false, true]);
  });

  describe('after a pose that was redrawn', () => {
    /** The writes of one flush after the redraw, which put T behind and queue the writer of U. */
    function redrawn() {
      const late = new LateWrites();
      late.redraw();
      late.queue('ToT', 'A');
      late.begin();
      late.write('ToT', 'T');
      late.queue('ToU', 'T');
      return late;
    }

    it('puts what follows it behind, though no other driver covers it', () => {
      const late = redrawn();
      late.pass('T', 'V');
      expect(['T', 'V'].map((key) => late.isBehind(key))).toEqual([true, true]);
    });

    it('puts the end of a chain behind that lands at a later flush', () => {
      const late = redrawn();
      late.begin();
      late.write('ToU', 'U');
      expect(['T', 'U'].map((key) => late.isBehind(key))).toEqual([false, true]);
    });

    it('goes over the others with a pose that the redraw itself moved', () => {
      const late = new LateWrites();
      late.redraw();
      late.move('A');
      late.queue('ToT', 'A');
      late.pass('A', 'V');
      expect(late.isBehind('V')).toBe(false);
      late.begin();
      late.write('ToT', 'T');
      expect(late.isBehind('T')).toBe(false);
    });

    it('goes over the others again with a pose that moved since', () => {
      const late = redrawn();
      late.begin();
      late.queue('ToT', 'A');
      late.begin();
      late.write('ToT', 'T');
      expect(late.isBehind('T')).toBe(false);
    });

    it('goes over the others with a writer that the old pose queued, once a new one moves it too', () => {
      const late = redrawn();
      late.renew();
      late.write('ToU', 'U');
      expect(late.isBehind('U')).toBe(false);
    });
  });
});
