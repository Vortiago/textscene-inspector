/**
 * The mount lifecycle of a clip-owning driver, AnimationPlayer or GLB. Each
 * Component keeps its clip construction, mixer root, pose snapshot and
 * `usePlaybackLoop` call. AnimationTree owns no clips, so it does not use this.
 */

import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { releaseStoppedMixerOutputs } from './mixerOutputs';
import { AnimationMixer, type AnimationAction, type AnimationClip, type Object3D } from 'three';
import { usePlayerTransport } from '../contexts/AnimationTransportContext';
import { useRegisterDriver, type BoundClips } from '../contexts/AnimationDriverContext';
import { usePlayerRegistration } from './usePlayerRegistration';
import { useRebindKey } from './useRebindKey';

interface UseAnimationDriverMountParams {
  /**
   * The object the AnimationMixer is rooted on. Null while loading (async
   * arrival). Once non-null and stable, the mixer is built whenever the driver
   * is active and clips are available.
   */
  object: Object3D | null;
  /** The clips the driver owns (built by the caller), for their names and durations. */
  clips: AnimationClip[];
  /** Whether Godot gives the node more clips than `clips`, so an AnimationTree calls none missing. */
  hasUnreadClips: boolean;
  /** Stable library order when a target changes the mixer templates without changing the player. */
  library?: readonly { name: string }[];
  /**
   * Binds `clips` to the objects they move. The mixer build calls it, and so does an AnimationTree
   * that plays these clips, so both bind against the scene as it stands then.
   */
  bind: () => BoundClips;
  /** This driver's node path in the scene tree; null outside a NodePathProvider. */
  nodePath: string | null;
  /**
   * Whether this driver is the selected node. When false, the transport is not
   * registered and no mixer is built unless `buildMixer` says so.
   */
  isActive: boolean;
  /**
   * Whether to build the mixer, when narrower than `isActive`, its default. Godot
   * lists an inactive player's clips, and an AnimationTree follows its own flag
   * (ADR-0019), but that player's `seek_internal` refuses every scrub
   * (animation_player.cpp:664): a mixer's bindings, interpolants and pose snapshot go unused.
   */
  buildMixer?: boolean;
  /**
   * Clip name to pre-select when the driver registers with the transport
   * (`autoplay` in Godot terms). Passed through to `registerPlayer`.
   */
  autoplay?: string;
  /** Clip name → duration in seconds, for the transport's scrubber. */
  durations: Record<string, number>;
  /** Clip name → whether it loops. */
  loops?: Record<string, boolean>;
  /** The node's `speed_scale`, for a running game to tell which end a clip runs to. */
  speedScale?: number;
  /**
   * Called once when the mixer is built, with the objects the bound clips move:
   * the driver takes its pose snapshot here, after all mixer state is ready.
   */
  onMixerBuilt: (targets: Object3D[]) => void;
  /**
   * Restores the authored pose from the `onMixerBuilt` snapshot on teardown.
   * It runs after `stopAllAction`, so it wins over THREE's own binding restore.
   */
  restore: () => void;
}

export interface UseAnimationDriverMountResult {
  /** The live AnimationMixer, or null while the driver is inactive or unloaded. */
  mixerRef: MutableRefObject<AnimationMixer | null>;
  /** Map of clip name → AnimationAction, populated while the mixer is live. */
  actionsRef: MutableRefObject<Map<string, AnimationAction>>;
}

export function useAnimationDriverMount(
  params: UseAnimationDriverMountParams
): UseAnimationDriverMountResult {
  const { object, clips, hasUnreadClips, bind, nodePath, isActive, autoplay, durations, loops, speedScale } =
    params;
  const { onMixerBuilt, restore } = params;
  const buildMixer = params.buildMixer ?? isActive;

  const transport = usePlayerTransport(nodePath);
  const registerDriver = useRegisterDriver();

  const mixerRef = useRef<AnimationMixer | null>(null);
  const actionsRef = useRef<Map<string, AnimationAction>>(new Map());
  /** Written only by the mixer build below: the binding it plays, until teardown. */
  const boundRef = useRef<BoundClips | null>(null);
  const rebindKey = useRebindKey(
    useMemo(() => ({ isStale: () => boundRef.current?.isStale() ?? false }), [])
  );

  // Registered while selected, even with zero clips, so the Animation tab shows
  // "no animations" for an instanced driver outside the parse-time flattenedNodes.
  const { registerPlayer } = transport;
  const library = params.library ?? clips;
  usePlayerRegistration(
    registerPlayer,
    isActive ? { clips: library.map((c) => c.name), durations, autoplay, loops, speedScale } : null
  );

  // Published whenever clips are loaded, selected or not, so an AnimationTree
  // whose `anim_player` resolves here can root its blended mixer.
  useEffect(() => {
    if (!object || clips.length === 0 || nodePath === null) return;
    return registerDriver(nodePath, { object, clips, hasUnreadClips, bind });
  }, [object, clips, hasUnreadClips, bind, nodePath, registerDriver]);

  // Built only while the driver would use one and is loaded (ADR-0012), and again when a load
  // mounts a target the binding missed. The
  // teardown stops, then restores, so the driver's snapshot wins over THREE's
  // own binding restore.
  useEffect(() => {
    if (!buildMixer || !object || clips.length === 0) return;

    const mixer = new AnimationMixer(object);
    const bound = bind();
    boundRef.current = bound;
    const actions = new Map<string, AnimationAction>();
    for (const clip of bound.clips) {
      actions.set(clip.name, mixer.clipAction(clip));
    }

    mixerRef.current = mixer;
    actionsRef.current = actions;

    onMixerBuilt(bound.targets);

    return () => {
      mixer.stopAllAction();
      releaseStoppedMixerOutputs(actions);
      restore();
      mixerRef.current = null;
      actionsRef.current = new Map();
      boundRef.current = null;
    };
  }, [buildMixer, object, clips, bind, onMixerBuilt, restore, rebindKey]);

  return { mixerRef, actionsRef };
}
