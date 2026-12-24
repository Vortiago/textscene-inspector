import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
  ReportOptions,
  PlayerRegistration,
} from '../contexts/AnimationTransportContext.js';

const IGNORED = () => {};
const NOT_STARTED = { time: 0, isTurned: false };

/** Per live path, what a running game's view keeps of each player: one player mounts several hooks. */
class RuntimePlayers {
  /** Written only by each player's `registerPlayer` and its cleanup. */
  readonly registrations = new Map<string, PlayerRegistration>();

  /** `text` is the scene's parse when these players began: the same object until a new text. */
  constructor(readonly text: unknown) {}
}

const RuntimePlayersContext = createContext<RuntimePlayers | null>(null);
RuntimePlayersContext.displayName = 'RuntimePlayersContext';

/** The subtree's players play as the scene's calls say, as in a running game. */
export function RuntimePlaybackScope({ children }: { children: ReactNode }) {
  const text = useSceneText();
  const players = useMemo(() => new RuntimePlayers(text), [text]);
  return <RuntimePlayersContext.Provider value={players}>{children}</RuntimePlayersContext.Provider>;
}

/** The parse of the scene above, which a new text or another scene replaces. */
function useSceneText() {
  const scene = useOptionalHierarchy()?.scene ?? null;
  const subscribe = useCallback(
    (onChange: () => void) => (scene ? scene.subscribe(onChange) : subscribeToNothing()),
    [scene]
  );
  return useSyncExternalStore(subscribe, () => scene?.parse() ?? null);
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

  // Read once per playback, so a view goes on from where and the way any view drew it.
  const start = useMemo(
    () =>
      scene && playback && path !== null
        ? {
            time: startTimeOf(playback, scene.playbackPosition(path)),
            isTurned: scene.isPlaybackTurned(path),
          }
        : NOT_STARTED,
    [scene, playback, path]
  );

  const reportTime = useCallback(
    (time: number, options?: ReportOptions) => {
      if (!scene || !players || path === null) return;
      // A held playback stands where its call set it: a stop that keeps the pose is at the start.
      if (!playback?.isPlaying) return;
      scene.drawPlayback(path, playback.seeks, time, options?.isTurned ?? false);
      if (isAtEnd(playback, players.registrations.get(path), time)) scene.endPlayback(path, playback.seeks);
    },
    [scene, players, path, playback]
  );

  return useMemo(() => {
    if (!playback || playback.animation === '' || path === null) return null;
    return {
      activePath: path,
      isRuntime: true,
      setActivePath: IGNORED,
      clips: [],
      selectedClip: playback.animation,
      autoplayClip: null,
      hasPlayer: true,
      // A manual player has no process of its own, so only a call moves it (animation_mixer.cpp:458).
      playState: (playback.isPlaying && !isManual ? 'playing' : 'paused') satisfies PlayState,
      time: start.time,
      seeks: playback.seeks,
      poseSeek: playback.poseSeek,
      // Each play is a seek, except one that changes only the speed of a clip that plays.
      plays: 0,
      stopSeek: 0,
      duration: 0,
      playbackSpeed: playback.speed,
      isTurned: start.isTurned,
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
  }, [playback, path, start, registerPlayer, reportTime, isManual]);
}

/** A play goes on where any view drew it, and a stop that keeps the pose holds that pose. */
function startTimeOf({ playhead, keptPose, isPlaying }: PlaybackState, position: number | null): number {
  if (isPlaying) return position ?? playhead;
  return keptPose ?? playhead;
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
