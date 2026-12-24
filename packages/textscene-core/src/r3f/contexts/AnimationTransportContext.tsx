import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useOptionalHierarchy } from './HierarchyContext.js';
import { useRuntimeTransport } from '../animation/runtimeTransport.js';
import { nextSeek } from '../../scene/playback/scenePlayback.js';

// The transport starts stopped, so a loaded scene shows its authored pose (ADR-0011).
export type PlayState = 'stopped' | 'playing' | 'paused';

/**
 * The preview loop override: 'auto' keeps the authored `loop_mode`, or a GLB's
 * infinite repeat. 'loop' forces an infinite repeat, 'once' one clamped pass.
 */
export type LoopOverride = 'auto' | 'loop' | 'once';

export interface PlayerRegistration {
  /** Clip names the player owns, in authored order. */
  clips: string[];
  /** Clip name → duration in seconds. */
  durations: Record<string, number>;
  /** The clip selected on registration, else the first. */
  autoplay?: string;
  /** Clip name → whether it loops, so a running game hears a clip that ran to its end. */
  loops?: Record<string, boolean>;
  /** The node's `speed_scale`, whose sign with the call's speed says which end a clip runs to. */
  speedScale?: number;
  /** Why the driver has no clip to play, as a sentence without its full stop. */
  stopReason?: string;
}

export interface ReportOptions {
  readonly immediate?: boolean;
  /** Whether an end of a ping-pong clip turned the playhead, so it runs against its speed. */
  readonly isTurned?: boolean;
}

export interface AnimationTransport {
  /** The live path of the node the transport drives: the previewer's selected node. Null drives none. */
  activePath: string | null;
  setActivePath(path: string | null): void;
  clips: string[];
  selectedClip: string | null;
  /** The player's `autoplay` clip, which the selector marks. */
  autoplayClip: string | null;
  /**
   * True while a selected AnimationPlayer is registered. It decides the
   * Animation tab, instanced players included.
   */
  hasPlayer: boolean;
  /** Why the registered driver has no clip to play, where it knows. */
  stopReason?: string;
  /** A running game drives the playhead independently of the skeleton's process clock. */
  isRuntime?: boolean;
  playState: PlayState;
  /** Playhead position in seconds. */
  time: number;
  /** Changes with each call that sets the playhead to `time`, never to a number a scene call used. */
  seeks: number;
  /** The `seeks` of the last call that draws a pose. Undefined where each call draws one. */
  poseSeek?: number;
  /** Counts each play, so a driver sees one that follows a pause or a stop in the same frame. */
  plays: number;
  /** The `seeks` of the last stop, so a driver sees one that a play or a pause follows in the same frame. */
  stopSeek: number;
  /** The pass on which a seek puts a ping-pong clip. Undefined keeps the pass it runs. */
  isTurned?: boolean;
  /** The selected clip's duration, 0 when none. */
  duration: number;
  /** A preview rate multiplier on top of the authored `speed_scale`. It resets to 1 on registration. */
  playbackSpeed: number;
  setPlaybackSpeed(speed: number): void;
  /** The preview loop override. It resets to 'auto' on player registration. */
  loopOverride: LoopOverride;
  setLoopOverride(mode: LoopOverride): void;
  /** Registers the scene's AnimationPlayer and returns the cleanup. */
  registerPlayer(registration: PlayerRegistration): () => void;
  play(): void;
  pause(): void;
  stop(): void;
  seek(time: number): void;
  selectClip(name: string): void;
  /** The playhead for the scrubber, at most every REPORT_THROTTLE_MS unless `immediate`. */
  reportTime(time: number, options?: ReportOptions): void;
}

/** 10 Hz reads as smooth for a scrubber without a re-render of every consumer each frame. */
export const REPORT_THROTTLE_MS = 100;

const RESET_CLIP = 'RESET';

/** The default clip: autoplay, else the first non-RESET clip, else the first clip, else none. */
function defaultClip(reg: PlayerRegistration): string | null {
  if (reg.autoplay && reg.clips.includes(reg.autoplay)) return reg.autoplay;
  return reg.clips.find((c) => c !== RESET_CLIP) ?? reg.clips[0] ?? null;
}

const NO_TRANSPORT: AnimationTransport = {
  activePath: null,
  setActivePath: () => {},
  clips: [],
  selectedClip: null,
  autoplayClip: null,
  hasPlayer: false,
  playState: 'stopped',
  time: 0,
  seeks: 0,
  plays: 0,
  stopSeek: 0,
  duration: 0,
  playbackSpeed: 1,
  setPlaybackSpeed: () => {},
  loopOverride: 'auto',
  setLoopOverride: () => {},
  registerPlayer: () => () => {},
  play: () => {},
  pause: () => {},
  stop: () => {},
  seek: () => {},
  selectClip: () => {},
  reportTime: () => {},
};

const AnimationTransportContext = createContext<AnimationTransport>(NO_TRANSPORT);
AnimationTransportContext.displayName = 'AnimationTransportContext';

export function useAnimationTransport(): AnimationTransport {
  return useContext(AnimationTransportContext);
}

/** In a running game, the playback the scene's calls leave on the player, else the view's transport. */
export function usePlayerTransport(playerPath: string | null, isManual = false): AnimationTransport {
  const view = useAnimationTransport();
  const scene = useOptionalHierarchy()?.scene ?? null;
  const runtime = useRuntimeTransport(scene, playerPath, isManual);
  return runtime ?? view;
}

/** Whether the transport of the player at `path` drives it. */
export function useIsActivePath(path: string | null): boolean {
  const { activePath } = usePlayerTransport(path);
  return path !== null && activePath === path;
}

/** The transport a provider above gives, or null with none. */
export function useOuterAnimationTransport(): AnimationTransport | null {
  const transport = useContext(AnimationTransportContext);
  return transport === NO_TRANSPORT ? null : transport;
}

/** Gives the view `transport`, as a render worker gives its view the page's. */
export function ProvidedAnimationTransport({
  transport,
  children,
}: {
  transport: AnimationTransport;
  children: ReactNode;
}) {
  return (
    <AnimationTransportContext.Provider value={transport}>{children}</AnimationTransportContext.Provider>
  );
}

/** The view's transport: the one a provider above gives, so the previewer's Animation tab drives it. */
export function AnimationTransportScope({ children }: { children: ReactNode }) {
  const hasOuter = useContext(AnimationTransportContext) !== NO_TRANSPORT;
  return hasOuter ? children : <AnimationTransportProvider>{children}</AnimationTransportProvider>;
}

export function AnimationTransportProvider({ children }: { children: ReactNode }) {
  const [activePath, setActivePath] = useState<string | null>(null);
  const [registration, setRegistration] = useState<PlayerRegistration | null>(null);
  const [selectedClip, setSelectedClip] = useState<string | null>(null);
  const [playState, setPlayState] = useState<PlayState>('stopped');
  const [time, setTime] = useState(0);
  const [playbackSpeed, setPlaybackSpeedState] = useState(1);
  const [loopOverride, setLoopOverride] = useState<LoopOverride>('auto');
  const [seeks, setSeeks] = useState(0);
  const [plays, setPlays] = useState(0);
  const [stopSeek, setStopSeek] = useState(0);

  const clips = useMemo(() => registration?.clips ?? [], [registration]);
  const hasPlayer = registration !== null;
  const stopReason = registration?.stopReason;
  const autoplayClip =
    registration?.autoplay && clips.includes(registration.autoplay) ? registration.autoplay : null;
  const duration = (selectedClip ? registration?.durations[selectedClip] : undefined) ?? 0;

  /** Each call that sets the playhead counts as a seek, so a driver leaves the time it last drew. */
  const setPlayhead = useCallback((t: number): number => {
    const seek = nextSeek();
    setTime(t);
    setSeeks(seek);
    return seek;
  }, []);

  const stop = useCallback(() => {
    setPlayState('stopped');
    setStopSeek(setPlayhead(0));
  }, [setPlayhead]);

  const registerPlayer = useCallback(
    (reg: PlayerRegistration) => {
      // Registration and unregistration share one reset, so no override of the last player applies.
      const resetPlayback = () => {
        stop();
        setPlaybackSpeedState(1);
        setLoopOverride('auto');
      };
      setRegistration(reg);
      setSelectedClip(defaultClip(reg));
      resetPlayback();
      return () => {
        setRegistration(null);
        setSelectedClip(null);
        resetPlayback();
      };
    },
    [stop]
  );

  // A zero, negative or non-finite speed would freeze or reverse playback silently.
  const setPlaybackSpeed = useCallback((speed: number) => {
    setPlaybackSpeedState(Number.isFinite(speed) && speed > 0 ? speed : 1);
  }, []);

  const play = useCallback(() => {
    if (!selectedClip) return;
    setPlayState('playing');
    setPlays((count) => count + 1);
  }, [selectedClip]);

  const pause = useCallback(() => setPlayState('paused'), []);

  const clampTime = useCallback(
    (t: number) => {
      const max = (selectedClip ? registration?.durations[selectedClip] : undefined) ?? 0;
      return Math.max(0, Math.min(t, max));
    },
    [registration, selectedClip]
  );

  const seek = useCallback((t: number) => void setPlayhead(clampTime(t)), [clampTime, setPlayhead]);

  const selectClip = useCallback(
    (name: string) => {
      setSelectedClip(name);
      setPlayhead(0);
    },
    [setPlayhead]
  );

  // Called every frame while playing. The throttle keeps the other consumers,
  // the mixer-owning component above all, from re-rendering 60 times a second.
  const lastCommitRef = useRef(0);
  const reportTime = useCallback(
    (t: number, options?: { immediate?: boolean }) => {
      const now = Date.now();
      if (!options?.immediate && now - lastCommitRef.current < REPORT_THROTTLE_MS) return;
      lastCommitRef.current = now;
      setTime(clampTime(t));
    },
    [clampTime]
  );

  const value = useMemo<AnimationTransport>(
    () => ({
      activePath,
      setActivePath,
      clips,
      selectedClip,
      autoplayClip,
      hasPlayer,
      stopReason,
      playState,
      time,
      seeks,
      plays,
      stopSeek,
      duration,
      playbackSpeed,
      setPlaybackSpeed,
      loopOverride,
      setLoopOverride,
      registerPlayer,
      play,
      pause,
      stop,
      seek,
      selectClip,
      reportTime,
    }),
    [
      activePath,
      clips,
      selectedClip,
      autoplayClip,
      hasPlayer,
      stopReason,
      playState,
      time,
      duration,
      playbackSpeed,
      setPlaybackSpeed,
      loopOverride,
      setLoopOverride,
      registerPlayer,
      play,
      pause,
      stop,
      seek,
      seeks,
      plays,
      stopSeek,
      selectClip,
      reportTime,
    ]
  );

  return <AnimationTransportContext.Provider value={value}>{children}</AnimationTransportContext.Provider>;
}
