import { describe, expect, it, vi } from 'vitest';
import type { AnimationTransport } from '../contexts/AnimationTransportContext.js';
import { channelPair } from './portChannel.testkit';
import type { AnimationTransportProtocol } from './animationTransportRelay';
import { pageMessageCounter, workerMessageCounter } from './messageCounter';
import { servePageTransport, workerTransport } from './animationTransportRelay.js';

function pageTransport(overrides: Partial<AnimationTransport> = {}): AnimationTransport {
  return {
    activePath: 'Scene/AnimationPlayer',
    setActivePath: vi.fn(),
    clips: ['walk'],
    selectedClip: 'walk',
    autoplayClip: null,
    hasPlayer: true,
    playState: 'stopped',
    time: 0,
    seeks: 0,
    plays: 0,
    stopSeek: 0,
    duration: 2,
    playbackSpeed: 1,
    setPlaybackSpeed: vi.fn(),
    loopOverride: 'auto',
    setLoopOverride: vi.fn(),
    registerPlayer: vi.fn(() => vi.fn()),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    selectClip: vi.fn(),
    reportTime: vi.fn(),
    ...overrides,
  };
}

const delivered = () => new Promise((resolve) => setTimeout(resolve, 10));

function relayed() {
  const sent = vi.fn();
  const received = vi.fn();
  const { page, worker } = channelPair<AnimationTransportProtocol>({
    page: pageMessageCounter({ commandSent: sent, viewChangeSent: sent }),
    worker: workerMessageCounter(received),
  });
  return {
    served: servePageTransport(page),
    inWorker: workerTransport(worker),
    sent,
    received,
  };
}

describe('the animation transport relay', () => {
  it("gives the worker's view the page's transport state", async () => {
    const { served, inWorker } = relayed();
    served.show(pageTransport({ playState: 'playing' }));
    await delivered();
    expect(inWorker.get()).toMatchObject({ playState: 'playing', selectedClip: 'walk', hasPlayer: true });
  });

  it("gives the worker's view a play that leaves the page playing", async () => {
    const { served, inWorker } = relayed();
    served.show(pageTransport({ playState: 'playing', plays: 1 }));
    served.show(pageTransport({ playState: 'playing', plays: 2 }));
    await delivered();
    expect(inWorker.get()?.plays).toBe(2);
  });

  it("gives the worker's view a stop that a play follows at once", async () => {
    const { served, inWorker } = relayed();
    served.show(pageTransport({ playState: 'playing', stopSeek: 1 }));
    served.show(pageTransport({ playState: 'playing', stopSeek: 2 }));
    await delivered();
    expect(inWorker.get()?.stopSeek).toBe(2);
  });

  it("gives the worker's view why the selected driver has no clip", async () => {
    const { served, inWorker } = relayed();
    const stopReason = '"Tree" has no tree_root, so it plays nothing';
    served.show(pageTransport({ clips: [], selectedClip: null, stopReason }));
    await delivered();
    expect(inWorker.get()?.stopReason).toBe(stopReason);
  });

  it("gives the worker no transport while the page has none, so the worker's view keeps its own", async () => {
    const { served, inWorker } = relayed();
    served.show(pageTransport());
    served.show(null);
    await delivered();
    expect(inWorker.get()).toBeNull();
  });

  it("registers the worker's player on the page, and unregisters it", async () => {
    const { served, inWorker } = relayed();
    const unregister = vi.fn();
    const transport = pageTransport({ registerPlayer: vi.fn(() => unregister) });
    served.show(transport);
    await delivered();

    const release = inWorker.get()!.registerPlayer({ clips: ['walk'], durations: { walk: 2 } });
    await delivered();
    expect(transport.registerPlayer).toHaveBeenCalledWith({ clips: ['walk'], durations: { walk: 2 } });

    release();
    await delivered();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it("unregisters the worker's players from the page once the page stops serving", async () => {
    const { served, inWorker } = relayed();
    const unregister = vi.fn();
    served.show(pageTransport({ registerPlayer: vi.fn(() => unregister) }));
    await delivered();
    inWorker.get()!.registerPlayer({ clips: ['walk'], durations: { walk: 2 } });
    await delivered();

    served.dispose();

    expect(unregister).toHaveBeenCalledOnce();
  });

  it("runs the worker's calls on the page's transport", async () => {
    const { served, inWorker } = relayed();
    const transport = pageTransport();
    served.show(transport);
    await delivered();

    inWorker.get()!.reportTime(1.5, { immediate: true });
    await delivered();

    expect(transport.reportTime).toHaveBeenCalledWith(1.5, { immediate: true });
  });

  it("drops a playhead the worker read before the page's latest seek", async () => {
    const { served, inWorker } = relayed();
    const transport = pageTransport({ playState: 'paused', seeks: 1 });
    served.show(transport);
    await delivered();
    const beforeSeek = inWorker.get()!;
    served.show({ ...transport, time: 1, seeks: 2 });
    beforeSeek.reportTime(0.1, { immediate: true });
    await delivered();
    expect(transport.reportTime).not.toHaveBeenCalled();
  });

  it('sends no state, and counts no change, when only the playhead the worker reported moved', async () => {
    const { served, sent } = relayed();
    served.show(pageTransport({ playState: 'playing', time: 0.1 }));
    served.show(pageTransport({ playState: 'playing', time: 0.2 }));
    expect(sent).toHaveBeenCalledOnce();
  });

  it('sends the exact playhead the page holds once playback pauses', async () => {
    const { served, inWorker } = relayed();
    served.show(pageTransport({ playState: 'paused', time: 1.0 }));
    served.show(pageTransport({ playState: 'paused', time: 1.05 }));
    await delivered();
    expect(inWorker.get()?.time).toBe(1.05);
  });

  it('counts each state it sends as a change the worker draws', async () => {
    const { served, sent, received } = relayed();
    served.show(pageTransport());
    served.show(pageTransport({ seeks: 1, time: 1 }));
    await delivered();
    expect(sent).toHaveBeenCalledTimes(2);
    expect(received).toHaveBeenCalledTimes(2);
  });
});
