import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { Scene } from '../../scene/openScene.js';
import type { PlaybackState } from '../../scene/playback/scenePlayback.js';
import { absolutePathOf } from '../../scene/nodePathWalk.js';
import { isBackward } from '../../scene/playback/playbackTarget.js';
import { subscribeToNothing } from '@textscene/utils/subscribeToNothing';
import * as logger from '@textscene/utils/logger';

import { FreedNodeError } from '../../scene/freedNodeError.js';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import type {
  AnimationTransport,
  PlayState,
  PlayerRegistration,
} from '../contexts/AnimationTransportContext.js';

const IGNORED = () => {};

/** Per live path, what a running game's view keeps of each player: one player mounts several hooks. */
class RuntimePlayers {
  /** Written only by each player's `registerPlayer` and its cleanup. */
  readonly registrations = new Map<string, PlayerRegistration>();
  /** Written only by each player's `reportTime`: the clip time drawn last, where a kept pose holds. */
  readonly drawnTimes = new Map<string, number>();

  /** `text` counts the texts the scene had shown when these players began. */
  constructor(readonly text: number) {}
}

const RuntimePlayersContext = createContext<RuntimePlayers | null>(null);
RuntimePlayersContext.displayName = 'RuntimePlayersContext';

/** The subtree's players play as the scene's calls say, as in a running game. */
export function RuntimePlaybackScope({ children }: { children: ReactNode }) {
  const text = useTextCount();
  const players = useMemo(() => new RuntimePlayers(text), [text]);
  return <RuntimePlayersContext.Provider value={players}>{children}</RuntimePlayersContext.Provider>;
}

/** How many texts the scene above has shown: its parse is the same object until a new text. */
function useTextCount(): number {
  const scene = useOptionalHierarchy()?.scene ?? null;
  const subscribe = useCallback(
    (onChange: () => void) => (scene ? scene.subscribe(onChange) : subscribeToNothing()),
    [scene]
  );
  const text = useSyncExternalStore(subscribe, () => scene?.parse() ?? null);
  const [counted, setCounted] = useState({ text, count: 0 });
  if (counted.text !== text) setCounted({ text, count: counted.count + 1 });
  return counted.count;
}

/** Null before any call or outside a running game, so the view's transport drives the player. */
export function useRuntimeTransport(
  scene: Scene | null,
  playerPath: string | null,
  isManual: boolean
): AnimationTransport | null {
  const players = useContext(RuntimePlayersContext);
  const path = scene && players ? playerPath : null;
  const subscribe = useCallback(
    (onChange: () => void) =>
      scene && path !== null ? scene.observe(absolutePathOf(path), onChange) : subscribeToNothing(),
    [scene, path]
  );
  const playback = useSyncExternalStore(subscribe, () =>
    scene && path !== null ? scene.playback(path) : null
  );

  // A new text frees every node, so each player readies again, as a node entering the tree does.
  const text = players?.text;
  useEffect(() => {
    if (!scene || path === null) return;
    scene.readyPlayback(path).catch((error: unknown) => {
      // A new text frees the node before its ready ends, and the effect runs the ready again.
      if (!(error instanceof FreedNodeError))
        logger.error(`[Animation] ready of ${path}: ${logger.messageOf(error)}`);
    });
  }, [scene, path, text]);

  const registerPlayer = useCallback(
    (registration: PlayerRegistration) => {
      if (!players || path === null) return IGNORED;
      players.registrations.set(path, registration);
      return () => {
        if (players.registrations.get(path) === registration) players.registrations.delete(path);
      };
    },
    [players, path]
  );

  const reportTime = useCallback(
    (time: number) => {
      if (!scene || !players || path === null) return;
      players.drawnTimes.set(path, time);
      // A held playback stands where its call set it: a stop that keeps the pose is at the start.
      if (!playback?.isPlaying) return;
      scene.drawPlayback(path, playback.seeks, time);
      if (isAtEnd(playback, players.registrations.get(path), time)) scene.endPlayback(path, playback.seeks);
    },
    [scene, players, path, playback]
  );

  // Read once per playback, so a kept pose holds where the view drew.
  const startTime = useMemo(
    () =>
      scene && playback && path !== null
        ? startTimeOf(playback, scene.playbackPosition(path), players?.drawnTimes.get(path) ?? 0)
        : 0,
    [scene, playback, players, path]
  );

  return useMemo(() => {
    if (!playback || playback.animation === '' || path === null) return null;
    return {
      activePath: path,
      setActivePath: IGNORED,
      clips: [],
      selectedClip: playback.animation,
      autoplayClip: null,
      hasPlayer: true,
      // A manual player has no process of its own, so only a call moves it (animation_mixer.cpp:458).
      playState: (playback.isPlaying && !isManual ? 'playing' : 'paused') satisfies PlayState,
      time: startTime,
      seeks: playback.seeks,
      duration: 0,
      playbackSpeed: playback.speed,
      setPlaybackSpeed: IGNORED,
      loopOverride: 'auto',
      setLoopOverride: IGNORED,
      registerPlayer,
      play: IGNORED,
      pause: IGNORED,
      stop: IGNORED,
      seek: IGNORED,
      selectClip: IGNORED,
      reportTime,
    };
  }, [playback, path, startTime, registerPlayer, reportTime, isManual]);
}

/** A play goes on where any view drew it, and a stop that keeps the pose holds where this view drew. */
function startTimeOf(
  { playhead, isPoseKept, isPlaying }: PlaybackState,
  position: number | null,
  drawn: number
): number {
  if (isPlaying) return position ?? playhead;
  return isPoseKept ? drawn : playhead;
}

/** A clip that does not loop ends at its end going forward, and at its start going backwards. */
function isAtEnd(
  playback: PlaybackState,
  registration: PlayerRegistration | undefined,
  time: number
): boolean {
  const duration = registration?.durations[playback.animation];
  if (duration === undefined || registration?.loops?.[playback.animation]) return false;
  return isBackward(playback.speed * (registration?.speedScale ?? 1)) ? time <= 0 : time >= duration;
}
