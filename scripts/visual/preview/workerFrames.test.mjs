import { once } from 'node:events';
import { join } from 'node:path';
import { MessageChannel } from 'node:worker_threads';
import { describe, expect, it, onTestFinished } from 'vitest';
import { REPO_ROOT } from '../../repoRoot.mjs';
import { isTestFile, readImporters } from '../../sourceTree.mjs';
import { awaitWorkerAnswer, workerFrameGate, WorkerOpening } from './workerFrames.mjs';

const fixture = 'demos/3d/platformer/game.tscn';

function loading(view, programs, pending = {}) {
  return {
    view,
    status: {
      loading: { splash: null },
      frame: programs ? { programs } : null,
      pending: { resources: 0, textures: 0, fonts: 0, modules: 0, ...pending },
    },
  };
}

const converging = (view) => ({ view, isConverging: true, status: { loading: null, settled: {} } });
const source = (text) => ({ name: 'command', payload: { kind: 'source', source: text } });
const mount = (view) => ({ name: 'mount', payload: { view } });

function drawing(view) {
  const opening = new WorkerOpening(fixture);
  opening.sent(mount(view), () => {});
  opening.sent(source('[gd_scene format=3]'));
  return opening;
}

describe('WorkerOpening', () => {
  it.each([
    { name: 'scene', payload: { rootScenePath: 'res://other.tscn' } },
    { name: 'dispose' },
    source('[gd_scene format=3]'),
  ])('follows the first text source and discards late reports after $name', async (last) => {
    const { port1, port2 } = new MessageChannel();
    onTestFinished(() => {
      port1.close();
      port2.close();
    });
    let current;
    new WorkerOpening(fixture).observe(port1, (stage) => {
      current = stage;
    });
    const send = (message) => port1.postMessage({ kind: 'event', ...message });
    async function report(count) {
      const delivered = once(port1, 'message');
      port2.postMessage({ kind: 'event', name: 'status', payload: loading(2, count) });
      await delivered;
      return current.idleMs(fixture, performance.now());
    }
    send(mount(2));
    send({ name: 'scene', payload: { rootScenePath: 'res://empty.tscn' } });
    send(source(null));
    expect(await report(2)).toBeNull();
    send({ name: 'scene', payload: { rootScenePath: 'res://game.tscn' } });
    send(source('[gd_scene format=3]'));
    expect(await report(3)).toBeGreaterThanOrEqual(0);
    send(last);
    expect(await report(4)).toBeNull();
  });

  it.each(['resources', 'textures', 'modules', 'fonts'])('counts draining %s as progress', (name) => {
    const opening = drawing(1);
    opening.report(loading(1, 0, { [name]: 1 }), 5);
    opening.report(loading(1, 0), 20);
    expect(opening.idleMs(fixture, 25)).toBe(5);
  });

  it('counts new programs on the mounted view and the completion of pending resources', () => {
    const opening = drawing(3);
    opening.report(loading(3, 0, { resources: 4 }), 10);
    expect(opening.idleMs(fixture, 20)).toBeNull();
    opening.report(loading(3, 1, { resources: 2 }), 30);
    expect(opening.idleMs(fixture, 40)).toBe(10);
    opening.report(loading(3, 1), 50);
    expect(opening.idleMs(fixture, 55)).toBe(5);
  });

  it('does not renew the deadline for repeated frames or fluctuating work', () => {
    const opening = drawing(1);
    opening.report(loading(1, 32, { resources: 1 }), 130_945);
    opening.report(loading(1, 32), 131_000);
    opening.report(loading(1, 30, { resources: 1 }), 150_000);
    opening.report(loading(1, 32), 179_000);
    expect(opening.idleMs(fixture, 180_000)).toBe(49_000);
  });

  it('counts each new low in the remaining frames of a still view only once', () => {
    const opening = drawing(1);
    const report = (now, frames, pending, view = 1) => {
      const message = loading(view, 31, pending);
      message.status.loading.framesToConverge = frames;
      opening.report(message, now);
    };
    report(100, 7);
    expect(opening.progress(fixture, 120)).toMatchObject({ idleMs: 20, frameIdleMs: null });
    report(140, 6);
    report(150, 7);
    report(160, 6);
    report(165, 5, {}, 2);
    report(170, 2, { resources: 1 });
    expect(opening.progress(fixture, 180)).toMatchObject({
      idleMs: 40,
      frameIdleMs: 40,
      fewestFrames: 6,
    });
    report(190, 5);
    report(200, 5);
    report(205, 0);
    report(210, -1);
    report(215, 1.5);
    report(220, NaN);
    expect(opening.progress(fixture, 225)).toMatchObject({ frameIdleMs: 35, fewestFrames: 5 });
    expect(opening.progress('other.tscn', 225).frameIdleMs).toBeNull();
    opening.sent(source('changed'), () => {});
    expect(opening.progress(fixture, 230).frameIdleMs).toBeNull();
  });

  it('keeps the frame budget with its mount, even if the next view needs fewer frames', () => {
    const opening = drawing(1);
    const report = (view, time, frames) => {
      const message = loading(view, 0);
      message.status.loading.framesToConverge = frames;
      opening.report(message, time);
    };
    report(1, 5, 4);
    expect(opening.idleMs(fixture, 7)).toBeNull();
    report(1, 10, 3);
    expect(opening.progress(fixture, 12)).toMatchObject({ idleMs: 2, frameIdleMs: 2 });
    opening.sent(mount(2), () => {});
    report(2, 15, 2);
    expect(opening.progress(fixture, 16)).toMatchObject({ idleMs: null, frameIdleMs: null, fewestFrames: 2 });
    report(2, 20, 1);
    opening.report(converging(2), 25);
    expect(opening.progress(fixture, 30)).toMatchObject({ idleMs: 5, frameIdleMs: 10, hasSettled: true });
    opening.sent(mount(3), () => {});
    opening.report(loading(3, 1), 35);
    expect(opening.progress(fixture, 36)).toMatchObject({
      idleMs: 1,
      frameIdleMs: null,
      fewestFrames: null,
      hasSettled: false,
    });
  });

  it.each([true, false])('counts the first settled frame once with isConverging %s', (isConverging) => {
    const opening = drawing(1);
    opening.report(loading(1, 18), 40_000);
    opening.report({ ...converging(1), isConverging }, 165_000);
    opening.report({ ...converging(1), isConverging: false }, 170_000);
    opening.report(converging(1), 179_000);
    expect(opening.idleMs(fixture, 180_000)).toBe(15_000);
    expect(opening.hasSettled).toBe(true);
  });

  it.each(['program', 'queue'])(
    'keeps %s progress across idle reports until the first settled frame',
    (kind) => {
      const opening = drawing(1);
      if (kind === 'queue') opening.report(loading(1, 0, { textures: 1 }), 5);
      opening.report(loading(1, kind === 'program' ? 2 : 0), 10);
      opening.report({ view: 1, status: { loading: null, settled: null } }, 20);
      expect(opening.hasSettled).toBe(false);
      expect(opening.idleMs(fixture, 25)).toBeNull();
      opening.report(converging(1), 30);
      expect(opening.hasSettled).toBe(true);
      expect(opening.idleMs(fixture, 35)).toBe(5);
      opening.report(converging(1), 40);
      expect(opening.idleMs(fixture, 45)).toBe(15);
    }
  );

  it('keeps the same deadline if the worker reports a pending frame after its first settled frame', () => {
    const opening = drawing(1);
    opening.report(loading(1, 18), 10);
    opening.report(converging(1), 20);
    opening.report({ view: 1, isConverging: false, status: { loading: null, settled: null } }, 30);
    opening.report(loading(1, 24), 40);
    opening.report(converging(1), 50);
    expect(opening.idleMs(fixture, 60)).toBe(40);
  });

  it('ignores a settled frame before the source has made progress', () => {
    const opening = drawing(1);
    opening.report(converging(1), 5);
    expect(opening.idleMs(fixture, 10)).toBeNull();
    opening.report(loading(1, 7), 15);
    expect(opening.idleMs(fixture, 20)).toBe(5);
  });

  it('clears the first frame wait on a source change or another mount', () => {
    const opening = drawing(1);
    const frame = converging(1);
    opening.report(loading(1, 18), 20);
    opening.report(frame, 30);
    expect(opening.idleMs(fixture, 36)).toBe(6);
    opening.sent(mount(2), () => {});
    opening.report(frame, 40);
    expect(opening.idleMs(fixture, 50)).toBeNull();
    opening.report(loading(2, 12), 60);
    expect(opening.hasSettled).toBe(false);
    expect(opening.idleMs(fixture, 65)).toBe(5);
    opening.report(converging(2), 70);
    expect(opening.idleMs(fixture, 75)).toBe(5);
    opening.sent(source('[gd_scene format=3]'), () => {});
    expect(opening.idleMs(fixture, 80)).toBeNull();
  });

  it('ignores another view, a different URL and reports after opening', () => {
    const opening = drawing(2);
    opening.report(loading(1, 32), 30);
    expect(opening.idleMs(fixture, 40)).toBeNull();
    opening.report(loading(2, 32), 50);
    expect(opening.idleMs('unit-box-mesh.tscn', 60)).toBeNull();
    opening.report({ view: 2, status: { loading: null } }, 70);
    expect(opening.idleMs(fixture, 80)).toBeNull();
  });
});

/** A page whose worker has asked `asks()` frames, read through `evaluate` as the browser counter is. */
function pageAsking(asks) {
  return { evaluate: async () => asks() };
}

/** A clock whose sleep passes at once, running `onSleep` as the time a frame takes. */
const fastClock = (onSleep = () => {}) => {
  let now = 0;
  return {
    now: () => now,
    sleep: async (ms) => {
      now += ms;
      onSleep();
    },
  };
};

describe('workerFrameGate', () => {
  it('waits past the two requests a worker can send before its first draw after a shot', async () => {
    let asks = 5;
    let drew = false;
    const gate = workerFrameGate(
      pageAsking(() => asks),
      fastClock(() => {
        if (asks === 5) asks += 2;
        else {
          drew = true;
          asks++;
        }
      })
    );
    await gate.markShot();

    await gate.awaitFrames();

    expect(drew).toBe(true);
  });

  it('waits for nothing on a page with no render worker', async () => {
    const clock = fastClock();
    const gate = workerFrameGate(
      pageAsking(() => 0),
      clock
    );
    await gate.markShot();

    await gate.awaitFrames();

    expect(clock.now()).toBe(0);
  });

  it('stops waiting once an idle worker draws nothing for a whole wait', async () => {
    const clock = fastClock();
    const gate = workerFrameGate(
      pageAsking(() => 3),
      clock
    );
    await gate.markShot();
    await gate.awaitFrames();
    const afterFirstWait = clock.now();

    await gate.awaitFrames();

    expect(clock.now()).toBe(afterFirstWait);
  });
});

describe('awaitWorkerAnswer', () => {
  it('waits past a frame and its advance request before reading the answer to an input', async () => {
    let asks = 5;

    await awaitWorkerAnswer(
      pageAsking(() => asks),
      fastClock(() => (asks += 1))
    );

    expect(asks).toBe(8);
  });

  it('waits for nothing on a page with no render worker', async () => {
    const clock = fastClock();

    await awaitWorkerAnswer(
      pageAsking(() => 0),
      clock
    );

    expect(clock.now()).toBe(0);
  });

  it('stops after one wait on an idle worker, which has nothing to answer', async () => {
    const clock = fastClock();

    await awaitWorkerAnswer(
      pageAsking(() => 3),
      clock
    );

    expect(clock.now()).toBe(3000);
  });
});

describe('the scripts that open a context of their own and wait for a worker frame', () => {
  const OPENS_CONTEXT = /\.newContext\(/;
  const WAITS_FOR_FRAME = /\b(?:settleCanvas|settledFrame|awaitInputShown|awaitWorkerAnswer)\(/;
  const roots = ['scripts', 'apps/textscene-web/.claude'].map((dir) => join(REPO_ROOT, dir));
  const openers = [...readImporters(REPO_ROOT, roots)].filter(
    ([path, text]) => !isTestFile(path) && OPENS_CONTEXT.test(text) && WAITS_FOR_FRAME.test(text)
  );

  it('finds the opener of the web gate, so the scan cannot pass on nothing', () => {
    expect(openers.map(([path]) => path)).toContain('scripts/e2e/openFixture.mjs');
  });

  it('install the count, without which a wait returns at once', () => {
    const uncounted = openers.filter(([, text]) => !text.includes('await observeWorkerFrames(context)'));
    expect(uncounted.map(([path]) => path)).toEqual([]);
  });
});
