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

  describe('while a pose is redrawn', () => {
    const redrawn = (...covered: string[]) => {
      const late = new LateWrites();
      late.redraw(covering(...covered));
      return late;
    };

    it('leaves each key behind, whether it follows another one or not', () => {
      const late = redrawn();
      late.queue('ToT', 'A');
      late.write('ToT', 'T');
      late.pass('T', 'V');
      expect(['A', 'T', 'V'].map((key) => late.isBehind(key))).toEqual([true, true, true]);
    });

    it('goes over the others with what follows a pose that an edit moved', () => {
      const late = redrawn();
      late.move('A');
      late.queue('ToT', 'A');
      late.write('ToT', 'T');
      late.pass('T', 'V');
      expect(['T', 'V'].map((key) => late.isBehind(key))).toEqual([false, false]);
    });

    it('goes over the others with a moved pose that follows one which did not move', () => {
      const late = redrawn();
      late.move('B');
      late.pass('A', 'B');
      late.pass('B', 'V');
      expect(['B', 'V'].map((key) => late.isBehind(key))).toEqual([false, false]);
    });

    it('leaves what follows a moved pose behind where another driver covers that pose', () => {
      const late = redrawn('A');
      late.move('A');
      late.pass('A', 'V');
      expect(late.isBehind('V')).toBe(true);
    });

    it('goes over the others again with what moves after it', () => {
      const late = redrawn();
      late.pass('A', 'V');
      late.begin(covering());
      late.pass('A', 'T');
      expect(['T', 'V'].map((key) => late.isBehind(key))).toEqual([false, false]);
    });
  });

  it('goes over the others with a writer that an old pose queued, once a new one moves it too', () => {
    const late = new LateWrites();
    late.queue('ToU', 'A');
    late.renew();
    late.begin(covering('A'));
    late.write('ToU', 'U');
    expect(late.isBehind('U')).toBe(false);
  });
});
