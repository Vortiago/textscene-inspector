import {
  REPORT_THROTTLE_MS,
  type AnimationTransport,
  type PlayerRegistration,
  type ReportOptions,
} from '../contexts/AnimationTransportContext.js';
import { createExternalStore, type ExternalStore } from '@textscene/utils/externalStore';
import type { PageChannel, WorkerChannel } from './portChannel.js';
import { sameElements } from '../../utils/sameElements.js';

/** What the worker's view reads of the page's transport. Its calls cross back as messages. */
export type TransportState = Pick<
  AnimationTransport,
  | 'activePath'
  | 'clips'
  | 'selectedClip'
  | 'autoplayClip'
  | 'hasPlayer'
  | 'stopReason'
  | 'isRuntime'
  | 'playState'
  | 'time'
  | 'seeks'
  | 'plays'
  | 'stopSeek'
  | 'duration'
  | 'playbackSpeed'
  | 'loopOverride'
>;

const CALLS = [
  'setActivePath',
  'setPlaybackSpeed',
  'setLoopOverride',
  'play',
  'pause',
  'stop',
  'seek',
  'selectClip',
] as const;
type TransportCall = (typeof CALLS)[number];

export interface TransportCallMessage {
  call: TransportCall;
  args: unknown[];
}

/** A playhead the worker's view drew, and the page's seek count in the state it drew from. */
export interface TransportReport {
  time: number;
  options?: ReportOptions;
  seeks: number;
}

export interface AnimationTransportProtocol {
  page: {
    events: { transport: TransportState | null };
    serves: Record<never, never>;
  };
  worker: {
    events: {
      transportCall: TransportCallMessage;
      transportReport: TransportReport;
      transportRegister: { id: number; registration: PlayerRegistration };
      transportUnregister: number;
    };
    serves: Record<never, never>;
  };
}

export interface PageTransport {
  /** Null when the page has no transport, so the worker's view keeps its own. */
  show(transport: AnimationTransport | null): void;
  /** Unregisters every player the worker registered: a terminated worker sends no unregister. */
  dispose(): void;
}

/** The page's half: sends the worker each new state of the page's transport. */
export function servePageTransport(channel: PageChannel<AnimationTransportProtocol>): PageTransport {
  let latest: AnimationTransport | null = null;
  let sent: TransportState | null | undefined;
  const registrations = new Map<number, () => void>();
  channel.on('transportCall', ({ call, args }) => {
    (latest?.[call] as ((...callArgs: unknown[]) => void) | undefined)?.(...args);
  });
  // A playhead read before the page's latest seek would undo that seek.
  channel.on('transportReport', ({ time, options, seeks }) => {
    if (latest?.seeks === seeks) latest.reportTime(time, options);
  });
  channel.on('transportRegister', ({ id, registration }) => {
    if (latest) registrations.set(id, latest.registerPlayer(registration));
  });
  channel.on('transportUnregister', (id) => {
    registrations.get(id)?.();
    registrations.delete(id);
  });
  return {
    show(transport) {
      latest = transport;
      const state = transport && stateOf(transport);
      if (sent !== undefined && isEcho(sent, state)) return;
      sent = state;
      channel.send('transport', state);
    },
    dispose() {
      registrations.forEach((unregister) => unregister());
      registrations.clear();
    },
  };
}

/** The worker's half: the page's transport for its view, null while the page has none. */
export function workerTransport(
  channel: WorkerChannel<AnimationTransportProtocol>
): ExternalStore<AnimationTransport | null> {
  const store = createExternalStore<AnimationTransport | null>(null);
  const calls = remoteCalls(channel);
  const report = throttledReport(channel);
  channel.on('transport', (state) => {
    store.set(
      state && { ...state, ...calls, reportTime: (time, options) => report(time, options, state.seeks) }
    );
  });
  return store;
}

function remoteCalls(
  channel: WorkerChannel<AnimationTransportProtocol>
): Omit<AnimationTransport, keyof TransportState | 'reportTime'> {
  const send =
    (call: TransportCall) =>
    (...args: unknown[]) =>
      channel.send('transportCall', { call, args });
  let nextRegistration = 0;
  const calls = Object.fromEntries(CALLS.map((call) => [call, send(call)])) as Pick<
    AnimationTransport,
    TransportCall
  >;
  return {
    ...calls,
    registerPlayer(registration) {
      const id = nextRegistration++;
      channel.send('transportRegister', { id, registration });
      return () => channel.send('transportUnregister', id);
    },
  };
}

/** The page throttles too: this spares a message each frame while a clip plays. */
function throttledReport(channel: WorkerChannel<AnimationTransportProtocol>) {
  let lastReportAt = -Infinity;
  return (time: number, options: ReportOptions | undefined, seeks: number) => {
    const now = performance.now();
    if (!options?.immediate && now - lastReportAt < REPORT_THROTTLE_MS) return;
    lastReportAt = now;
    channel.send('transportReport', { time, options, seeks } satisfies TransportReport);
  };
}

function stateOf(transport: AnimationTransport): TransportState {
  const { activePath, clips, selectedClip, autoplayClip, hasPlayer, stopReason, isRuntime } = transport;
  const { playState, time, seeks, plays, stopSeek, duration, playbackSpeed, loopOverride } = transport;
  return {
    activePath,
    clips,
    selectedClip,
    autoplayClip,
    hasPlayer,
    stopReason,
    isRuntime,
    playState,
    time,
    seeks,
    plays,
    stopSeek,
    duration,
    playbackSpeed,
    loopOverride,
  };
}

/** True when only a playing playhead moved: the worker reported it. A paused one is the exact pause time. */
function isEcho(sent: TransportState | null, next: TransportState | null): boolean {
  if (sent === null || next === null) return sent === next;
  const isTimeEcho = next.playState === 'playing' || Object.is(sent.time, next.time);
  return isTimeEcho && isSameApartFromTime(sent, next);
}

function isSameApartFromTime(sent: TransportState, next: TransportState): boolean {
  return (Object.keys(next) as (keyof TransportState)[]).every(
    (key) => key === 'time' || isSameValue(sent[key], next[key])
  );
}

function isSameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return sameElements(a, b);
  return Object.is(a, b);
}
