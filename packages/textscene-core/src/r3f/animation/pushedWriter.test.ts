import { describe, expect, it, vi } from 'vitest';
import { newPushStore } from '../contexts/pushStore.testkit';
import { PushedWriter } from './pushedWriter';
import type { IsCovered, PushedClip } from './usePushedWrites';
import { newPlace } from './posePlace.testkit';

/** A clip that samples a new value for each of `keys`, and a store whose reader of `turning` needs time. */
function stage(...keys: string[]) {
  const store = newPushStore<{ delta: number }>();
  const writer = new PushedWriter(store);
  const at = { keys, isTurning: true };
  const steps: number[] = [];
  const clip: PushedClip<{ delta: number }> = {
    name: 'slide',
    sample(_time, out, _back, step) {
      steps.push(step.delta);
      for (const key of at.keys) out.set(key, step);
    },
    advanceHeld: vi.fn(),
  };
  for (const key of keys)
    store.subscribe(key, (value) => {
      if (value && at.isTurning && 'restarts' in value) Object.assign(value, { needsFrame: true });
    });
  const valueOf = (key: string) => {
    const listener = vi.fn();
    store.subscribe(key, listener)();
    return listener.mock.calls[0]?.[0] ?? null;
  };
  const write = () => writer.write(clip, 0, false, { delta: 0, restarts: true }, newPlace());
  const hold = (delta = 0.1) => writer.advanceHeld(clip, 0, false, delta);
  return { at, store, writer, clip, steps, valueOf, write, hold };
}

const OTHER = { delta: 99 };

describe('PushedWriter', () => {
  it('writes each sampled key, and releases a key that the next sample lacks', () => {
    const { at, valueOf, write, writer } = stage('a', 'b');
    write();
    expect([valueOf('a'), valueOf('b')]).toEqual([expect.anything(), expect.anything()]);
    at.keys = ['a'];
    write();
    expect([valueOf('a'), valueOf('b')]).toEqual([expect.anything(), null]);
    expect(writer.isEmpty).toBe(false);
  });

  it('releases its own keys, and leaves the key that another driver wrote since', () => {
    const { store, valueOf, write, writer } = stage('a', 'b');
    write();
    store.set('b', OTHER);
    writer.release();
    expect([valueOf('a'), valueOf('b')]).toEqual([null, OTHER]);
    expect(writer.isEmpty).toBe(true);
  });

  it('writes over the key of another driver while its clip moves', () => {
    const { store, valueOf, write } = stage('a');
    write();
    store.set('a', OTHER);
    write();
    expect(valueOf('a')).not.toBe(OTHER);
  });
});

describe('the value of a writer at a key', () => {
  it('is the last one it wrote, until a sample lacks the key', () => {
    const { at, valueOf, write, writer } = stage('a', 'b');
    write();
    at.keys = ['a'];
    write();
    expect(writer.valueAt('a')).toBe(valueOf('a'));
    expect(writer.valueAt('b')).toBeUndefined();
  });

  it('goes on under the value of another driver', () => {
    const { store, write, hold, writer } = stage('a');
    write();
    store.set('a', OTHER);
    hold(0.2);
    expect(writer.valueAt('a')).toMatchObject({ delta: 0.2 });
  });

  it('is gone after the release', () => {
    const { write, writer } = stage('a');
    write();
    writer.release();
    expect(writer.valueAt('a')).toBeUndefined();
  });
});

describe('a held sample', () => {
  it('goes on until no reader needs time', () => {
    const { at, steps, write, hold } = stage('a');
    write();
    hold();
    at.isTurning = false;
    hold(0.2);
    hold(0.3);
    expect(steps).toEqual([0, 0.1, 0.2]);
  });

  it('stands while no time passes', () => {
    const { steps, write, hold } = stage('a');
    write();
    hold(0);
    expect(steps).toEqual([0]);
  });

  it('keeps off the key of another driver, goes on with the others, and takes the key back', () => {
    const { store, valueOf, write, hold } = stage('a', 'b');
    write();
    store.set('a', OTHER);
    hold();
    hold(0.2);
    expect([valueOf('a'), valueOf('b')]).toEqual([OTHER, expect.objectContaining({ delta: 0.2 })]);
    store.set('a', null);
    hold(0.3);
    expect(valueOf('a')).toMatchObject({ delta: 0.3 });
  });

  it('samples no more for a key that another driver has', () => {
    const { store, steps, write, hold } = stage('a');
    write();
    store.set('a', OTHER);
    hold();
    hold();
    hold();
    expect(steps).toEqual([0, 0.1]);
  });

  it('takes its only key back after frames in which another driver had it', () => {
    const { store, valueOf, write, hold } = stage('a');
    write();
    store.set('a', OTHER);
    hold();
    hold();
    store.set('a', null);
    expect(valueOf('a')).toMatchObject({ delta: 0.1 });
    hold(0.4);
    expect(valueOf('a')).toMatchObject({ delta: 0.4 });
  });

  it('publishes a queued update that was refused once its key is free', () => {
    const { at, clip, store, valueOf, write, hold } = stage('a', 'b');
    at.isTurning = false;
    write();
    store.set('b', OTHER);
    const queued = { delta: 7 };
    vi.mocked(clip.advanceHeld!).mockImplementationOnce((publish) => publish('b', queued));
    hold();
    expect(valueOf('b')).toBe(OTHER);
    store.set('b', null);
    expect(valueOf('b')).toBe(queued);
  });

  it('shows its value again as soon as another driver releases the key', () => {
    const { at, store, valueOf, write, hold } = stage('a');
    at.isTurning = false;
    write();
    const held = valueOf('a');
    store.set('a', OTHER);
    hold();
    expect(valueOf('a')).toBe(OTHER);
    store.set('a', null);
    expect(valueOf('a')).toBe(held);
  });

  it('gives a freed key to the held writer that wrote last', () => {
    const { store, clip, write, valueOf } = stage('a');
    write();
    const last = new PushedWriter(store);
    last.write(clip, 0, false, { delta: 5, restarts: true }, newPlace());
    store.set('a', OTHER);
    store.set('a', null);
    expect(valueOf('a')).toMatchObject({ delta: 5 });
    last.release();
    expect(valueOf('a')).toMatchObject({ delta: 0 });
  });

  it('goes over the value of another driver once it moved', () => {
    const { at, clip, store, valueOf } = stage('a');
    at.isTurning = false;
    const writer = new PushedWriter(store, (value, last) => value.delta !== last?.delta);
    writer.write(clip, 0, false, { delta: 1, restarts: true }, newPlace());
    store.set('a', OTHER);
    const holdAt = (delta: number) => {
      vi.mocked(clip.advanceHeld!).mockImplementationOnce((publish) => publish('a', { delta }));
      writer.advanceHeld(clip, 0, false, 0.1);
      return valueOf('a');
    };
    expect([holdAt(1), holdAt(2)]).toEqual([OTHER, { delta: 2 }]);
  });

  it('stays below another driver where it moved behind a covered value', () => {
    const { at, clip, store, valueOf } = stage('a');
    at.isTurning = false;
    const writer = new PushedWriter(store, () => true);
    writer.write(clip, 0, false, { delta: 1, restarts: true }, newPlace());
    store.set('a', OTHER);
    clip.isBehind = (key) => key === 'a';
    vi.mocked(clip.advanceHeld!).mockImplementationOnce((publish) => publish('a', { delta: 2 }));
    writer.advanceHeld(clip, 0, false, 0.1);
    expect([valueOf('a'), writer.valueAt('a')]).toEqual([OTHER, { delta: 2 }]);
  });

  it('writes below a driver that came after its place', () => {
    const { clip, store, writer, valueOf } = stage('a');
    const place = newPlace();
    store.set('a', OTHER);
    writer.write(clip, 0, false, { delta: 1, restarts: true }, place);
    expect(valueOf('a')).toBe(OTHER);
  });

  it('keeps the place of a key that moved on, also for a new writer that draws the held pose once more', () => {
    const { at, clip, store, valueOf } = stage('a', 'b');
    at.isTurning = false;
    const place = newPlace();
    const writerOf = () => new PushedWriter(store, (value, last) => value.delta !== last?.delta);
    const [first, second] = [writerOf(), writerOf()];
    const step = () => ({ delta: 1, restarts: true });
    first.write(clip, 0, false, step(), place);
    for (const key of ['a', 'b']) store.set(key, OTHER);
    vi.mocked(clip.advanceHeld!).mockImplementationOnce((publish) => publish('a', { delta: 2 }));
    first.advanceHeld(clip, 0, false, 0.1);
    first.release();
    place.hold();
    second.write(clip, 0, false, step(), place);
    expect(['a', 'b'].map(valueOf)).toEqual([expect.objectContaining({ delta: 1 }), OTHER]);
  });

  describe('drawn once more', () => {
    /** A writer whose key is another driver's by now. `draw` draws its held pose with a value of `delta`. */
    function drawn() {
      const { at, clip, store, valueOf } = stage('a');
      at.isTurning = false;
      const writer = new PushedWriter(store, (value, last) => value.delta !== last?.delta);
      const place = newPlace();
      const draw = (delta: number, next = clip) =>
        writer.write(next, 0, false, { delta, restarts: true }, place);
      draw(1);
      store.set('a', OTHER);
      place.hold();
      return { at, clip, writer, valueOf, draw };
    }

    it('keeps its place with the value that it had', () => {
      const { valueOf, draw } = drawn();
      draw(1);
      expect(valueOf('a')).toBe(OTHER);
    });

    it('goes over the others with a value that moved, and stays there', () => {
      const { valueOf, draw } = drawn();
      draw(2);
      draw(2);
      expect(valueOf('a')).toMatchObject({ delta: 2 });
    });

    it('keeps its place where the clip says that the moved value is behind', () => {
      const { clip, valueOf, writer, draw } = drawn();
      draw(2, { ...clip, isBehind: (key) => key === 'a' });
      expect([valueOf('a'), writer.valueAt('a')]).toEqual([OTHER, expect.objectContaining({ delta: 2 })]);
    });

    it('keeps the place of the pose at a key that it had not', () => {
      const { clip, store, valueOf } = stage('a');
      const place = newPlace();
      store.set('a', OTHER);
      place.hold();
      new PushedWriter(store, () => true).write(clip, 0, false, { delta: 1, restarts: true }, place);
      expect(valueOf('a')).toBe(OTHER);
    });

    it.each([
      ['keeps its place with the value that it had', 1, OTHER],
      ['goes over the others with another value', 2, { delta: 2 }],
    ])('%s, at a key that the redraw reaches later', (_what, delta, shown) => {
      const { at, clip, writer, valueOf, draw } = drawn();
      at.keys = [];
      draw(1);
      vi.mocked(clip.advanceHeld!).mockImplementationOnce((publish) => publish('a', { delta }));
      writer.advanceHeld(clip, 0, false, 0.1);
      expect(valueOf('a')).toEqual(shown);
    });

    it.each([
      ['keeps its place with the value that it had', 1, OTHER],
      ['goes over the others with another value', 2, expect.objectContaining({ delta: 2 })],
    ])('%s after a release', (_what, delta, shown) => {
      const { writer, valueOf, draw } = drawn();
      writer.release();
      draw(delta);
      expect(valueOf('a')).toEqual(shown);
    });

    it('covers no key after a release that shows a value from before its place', () => {
      const { clip, store } = stage('a');
      const writer = new PushedWriter(store);
      store.set('a', OTHER);
      const place = newPlace();
      const draw = () => writer.write(clip, 0, false, { delta: 1, restarts: true }, place);
      draw();
      writer.release();
      place.hold();
      const covered: boolean[] = [];
      vi.spyOn(clip, 'sample').mockImplementation((_time, _out, _isMovingBack, { isCovered }) => {
        covered.push(isCovered!('a'));
      });
      draw();
      expect(covered).toEqual([false]);
    });

    it('stays covered where its place moved on without a write', () => {
      const { at, clip, store, writer } = stage('a');
      at.isTurning = false;
      const place = newPlace();
      writer.write(clip, 0, false, { delta: 1, restarts: true }, place);
      store.set('a', OTHER);
      place.renew();
      const covered: boolean[] = [];
      clip.isTurning = (isCovered) => covered.push(isCovered('a')) > 1;
      writer.advanceHeld(clip, 0, false, 0.1);
      expect(covered).toEqual([true]);
    });

    it('tells the sample which keys another driver covers', () => {
      const { clip, draw } = drawn();
      const sample = vi.spyOn(clip, 'sample');
      draw(1);
      const { isCovered } = sample.mock.lastCall![3];
      expect(['a', 'absent'].map((key) => isCovered!(key))).toEqual([true, false]);
    });

    it('lands first what the clip before it had on its way', () => {
      const { clip, valueOf, draw } = drawn();
      clip.land = vi.fn((publish) => publish('a', { delta: 2 }));
      const next = { ...clip, land: vi.fn(), isBehind: () => true };
      draw(2, next);
      expect(valueOf('a')).toMatchObject({ delta: 2 });
      expect(next.land).not.toHaveBeenCalled();
    });

    it('lands what was on its way at a release', () => {
      const { clip, writer, valueOf, draw } = drawn();
      clip.land = (publish) => publish('a', { delta: 2 });
      writer.release();
      draw(2, { ...clip, land: undefined, isBehind: () => true });
      expect(valueOf('a')).toMatchObject({ delta: 2 });
    });
  });

  it('moves on with the value that it had once a new pose lacked the key', () => {
    const { at, clip, store, valueOf } = stage('a');
    at.isTurning = false;
    const writer = new PushedWriter(store, (value, last) => value.delta !== last?.delta);
    const draw = () => writer.write(clip, 0, false, { delta: 1, restarts: true }, newPlace());
    draw();
    at.keys = [];
    draw();
    store.set('a', OTHER);
    vi.mocked(clip.advanceHeld!).mockImplementationOnce((publish) => publish('a', { delta: 1 }));
    writer.advanceHeld(clip, 0, false, 0.1);
    expect(valueOf('a')).toEqual({ delta: 1 });
  });

  it.each([
    ['a new pose', false],
    ['a held pose that is drawn once more', true],
  ])('tells the sample of %s', (_what, isHeld) => {
    const { clip, writer } = stage('a');
    const sample = vi.spyOn(clip, 'sample');
    const place = newPlace();
    if (isHeld) place.hold();
    writer.write(clip, 0, false, { delta: 0, restarts: true }, place);
    expect(!!sample.mock.lastCall![3].isRedrawn).toBe(isHeld);
  });

  it('tells the clip and the sample which keys another driver covers', () => {
    const { at, clip, store, write, hold } = stage('a', 'b');
    at.isTurning = false;
    write();
    store.set('a', OTHER);
    const asked: boolean[][] = [];
    const ask = (isCovered: IsCovered) => void asked.push(['a', 'b', 'absent'].map(isCovered));
    clip.isTurning = (isCovered) => {
      ask(isCovered);
      return true;
    };
    const sample = vi.spyOn(clip, 'sample').mockImplementation((_time, _out, _isMovingBack, step) => {
      ask(step.isCovered!);
    });
    hold();
    expect(sample).toHaveBeenCalledOnce();
    clip.isTurning = () => false;
    vi.mocked(clip.advanceHeld!).mockImplementation((_publish, _release, isCovered) => ask(isCovered!));
    hold();
    expect(asked).toEqual(Array(3).fill([true, false, false]));
  });

  it('samples on for a turn of the clip as for a reader, and not after a release', () => {
    const { at, clip, writer, write, hold } = stage('a');
    at.isTurning = false;
    write();
    hold();
    const sample = vi.spyOn(clip, 'sample');
    const samplesWhile = (isTurning: boolean) => {
      clip.isTurning = () => isTurning;
      sample.mockClear();
      hold();
      return sample.mock.calls.length;
    };
    expect([false, true, false].map(samplesWhile)).toEqual([0, 1, 0]);
    writer.release();
    expect(samplesWhile(true)).toBe(0);
  });

  it('writes a key that still has its value no second time', () => {
    const { at, store, write, hold } = stage('a');
    at.isTurning = false;
    write();
    const listener = vi.fn();
    store.subscribe('a', listener);
    listener.mockClear();
    hold();
    expect(listener).not.toHaveBeenCalled();
  });

  it.each([
    ['release', ({ writer }: ReturnType<typeof stage>) => writer.release()],
    ['next write', ({ write }: ReturnType<typeof stage>) => write()],
  ])('forgets a refused value at the %s', (_what, end) => {
    const staged = stage('a');
    const { at, clip, store, valueOf, write, hold } = staged;
    at.isTurning = false;
    write();
    store.set('queued', OTHER);
    vi.mocked(clip.advanceHeld!).mockImplementationOnce((publish) => publish('queued', { delta: 7 }));
    hold();
    end(staged);
    store.set('queued', null);
    expect(valueOf('queued')).toBeNull();
  });

  it('releases a key that the turned sample lacks', () => {
    const { at, valueOf, write, hold } = stage('a', 'b');
    write();
    at.keys = ['a'];
    hold();
    expect(valueOf('b')).toBeNull();
  });

  it('drains the queued updates of the clip once no reader needs time', () => {
    const { at, clip, store, valueOf, write, hold } = stage('a', 'b');
    at.isTurning = false;
    write();
    store.set('b', OTHER);
    const queued = { delta: 7 };
    vi.mocked(clip.advanceHeld!).mockImplementationOnce((publish) => {
      publish('a', queued);
      publish('b', queued);
      publish('c', queued);
    });
    hold();
    expect(['a', 'b', 'c'].map(valueOf)).toEqual([queued, OTHER, queued]);
    vi.mocked(clip.advanceHeld!).mockImplementationOnce((_publish, release) => {
      release!('b');
      release!('c');
    });
    hold();
    expect(['a', 'b', 'c'].map(valueOf)).toEqual([queued, OTHER, null]);
  });
});
