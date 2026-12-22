/**
 * <AnimationTree>: an invisible node that drives another driver's clips through a blend tree or
 * state machine (ADR-0019). It renders an empty group, so it appears in the scene tree and its
 * children keep their transforms. It loads stopped, the user starts play, and stop or deselect
 * restores the authored pose.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AnimationMixer, type AnimationAction } from 'three';
import { warn } from '@textscene/utils/logger';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { node3dGroupSpread, transformFromNode3DProperties } from '../../../r3f/nodeTransform';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import {
  useAnimationTransport,
  useIsActivePath,
  type PlayState,
} from '../../../r3f/contexts/AnimationTransportContext';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import { releaseStoppedMixerOutputs } from '../../../r3f/animation/mixerOutputs';
import { useWriteMixerPose } from '../../../r3f/animation/useWriteMixerPose';
import { useAnimationDriver, type BoundClips } from '../../../r3f/contexts/AnimationDriverContext';
import { useRebindKey } from '../../../r3f/animation/useRebindKey';
import { useUniqueNamePaths } from '../../../r3f/useUniqueNames';
import { stepPlayback } from '../../../r3f/animation/stepPlayback';
import {
  clipTimeOf,
  isOnReturnPass,
  seekAction,
  standAt,
  startAction,
  switchLoopForward,
} from '../../../r3f/animation/actionHelpers';
import { applyLoopOverride } from '../../../r3f/animation/loopOverride';
import { snapshotPose, restoreSnapshot } from '../../../r3f/animation/poseSnapshot';
import { resolveTreeRoot } from './treeResources';
import { evaluateTree, reachedClips, treeStopReason } from './evaluateTree';
import { resolveAnimPlayerPath } from './resolveAnimPlayer';
import { dominantActionTime, dominantClip } from './dominantClip';
import type { AnimationTreeProperties } from './types';
import { firstBy } from '@textscene/utils/byKey';

/** @perFrame */
function pauseAction(action: AnimationAction): void {
  action.paused = true;
}

/** The clip time an action drew, and the pass of a ping-pong loop it drew it on. */
interface DrawnPlayhead {
  time: number;
  isOnReturnPass: boolean;
}

/**
 * Seeks on the pass the action runs: AnimationNodeAnimation keeps `backward` (animation_blend_tree.cpp:145).
 * @perFrame
 */
function seekOnPass(
  action: AnimationAction,
  time: number,
  opts: { weight: number; timeScale: number }
): void {
  const drawn = { time, isOnReturnPass: isOnReturnPass(action) };
  seekAction(action, time, opts);
  standAt(action, drawn);
}

/**
 * Stands each action of a rebuilt mixer where the last mixer drew its clip, else on `undrawnTime`.
 * @perFrame
 */
function standWhereDrawn(
  program: readonly { readonly clip: string }[],
  actions: ReadonlyMap<string, AnimationAction>,
  playheads: ReadonlyMap<string, DrawnPlayhead>,
  undrawnTime: number
): void {
  for (let i = 0; i < program.length; i++) {
    const { clip } = program[i]!;
    const action = actions.get(clip);
    const drawn = playheads.get(clip);
    if (action && drawn) standAt(action, drawn);
    else if (action) action.time = undrawnTime;
  }
}

/**
 * Notes the playhead of `clip` in the map it is called with as `this`.
 * @perFrame
 */
function noteDrawn(this: Map<string, DrawnPlayhead>, action: AnimationAction, clip: string): void {
  const playhead = this.get(clip) ?? { time: 0, isOnReturnPass: false };
  playhead.time = clipTimeOf(action);
  playhead.isOnReturnPass = isOnReturnPass(action);
  this.set(clip, playhead);
}

/** Why a tree plays nothing, whatever clips its driver holds. */
function unplayedReason(treeRoot: string | undefined, treeReason: string | null): string {
  // animation_tree.cpp:719
  if (!treeRoot) return 'has no tree_root';
  return treeReason ?? 'reaches no clip that the previewer reads';
}

export function AnimationTree({ node, children }: NodeComponentProps) {
  const properties = node.properties as AnimationTreeProperties;
  const { internalResources } = useSceneResources();
  const transport = useAnimationTransport();
  const nodePath = useNodePath();
  const isDriven = useIsActivePath(nodePath);

  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);

  // Resolve the tree and evaluate it at the authored `parameters/*` state, since a static
  // previewer has no game script driving the parameters. Both are pure, so the blend program is
  // stable across renders unless the scene or the parameters change.
  const evaluated = useMemo(() => {
    const root = resolveTreeRoot(properties.tree_root, internalResources);
    return {
      program: evaluateTree(root, properties.parameters),
      reached: reachedClips(root, properties.parameters),
      stopReason: treeStopReason(root, properties.parameters),
    };
  }, [properties.tree_root, properties.parameters, internalResources]);

  // Resolve `anim_player` to a node path and look up the driver there.
  const treeNames = useUniqueNamePaths(nodePath);
  const targetPath = useMemo(
    () => (nodePath === null ? null : resolveAnimPlayerPath(nodePath, properties.anim_player, treeNames)),
    [nodePath, properties.anim_player, treeNames]
  );
  const driver = useAnimationDriver(targetPath);

  const heldClips = useMemo(() => driver && new Set(driver.clips.map(({ name }) => name)), [driver]);
  // animation_mixer.cpp:1003: a tree that reaches a missing clip applies nothing, whatever the weight.
  const missingClip = useMemo(() => {
    if (!heldClips || driver?.hasUnreadClips) return null;
    return evaluated.reached.find((clip) => !heldClips.has(clip)) ?? null;
  }, [driver, heldClips, evaluated]);
  const program = useMemo(() => {
    if (missingClip !== null) return [];
    return heldClips ? evaluated.program.filter(({ clip }) => heldClips.has(clip)) : evaluated.program;
  }, [heldClips, missingClip, evaluated]);
  const stopReason = useMemo(() => {
    if (program.length > 0) return undefined;
    const reason = missingClip
      ? `reaches the clip "${missingClip}", which "${targetPath}" does not hold`
      : unplayedReason(properties.tree_root, evaluated.stopReason);
    return `"${node.name}" ${reason}, so it plays nothing`;
  }, [program, missingClip, targetPath, properties.tree_root, evaluated, node.name]);

  // Honour `active` (Godot only processes an active tree) and selection-driven
  // transport (ADR-0012): drive only while this is the selected, active node.
  const isActive = properties.active && isDriven;

  useEffect(() => {
    if (isActive && stopReason) warn(`[AnimationTree] ${stopReason}`);
  }, [isActive, stopReason]);

  // The Animation tab and scrubber show the dominant clip while selected.
  const dominant = useMemo(() => dominantClip(program), [program]);
  // Scrubber length = the longest active clip (a blend can mix clips of
  // different lengths; clamping to the dominant's would cut seeks short).
  // Memoised: the transport re-renders this component every frame while playing
  // (reportTime → setTime), so avoid re-scanning the clip list then.
  const scrubberDuration = useMemo(() => {
    if (!driver) return 0;
    const clipsByName = firstBy(driver.clips, (clip) => clip.name);
    let max = 0;
    for (const { clip } of program) {
      const duration = clipsByName.get(clip)?.duration ?? 0;
      if (duration > max) max = duration;
    }
    return max;
  }, [program, driver]);

  const { registerPlayer } = transport;
  useEffect(() => {
    if (!isActive) return;
    return registerPlayer({
      clips: dominant ? [dominant.clip] : [],
      durations: dominant ? { [dominant.clip]: scrubberDuration } : {},
      stopReason,
    });
  }, [isActive, dominant, scrubberDuration, stopReason, registerPlayer]);

  // Build a mixer rooted on the driver's object with one weighted action per
  // program clip, only while active, so a deselected tree never touches the scene.
  // Snapshot what the clips move so stop or deselect restores it.
  const mixerRef = useRef<AnimationMixer | null>(null);
  const actionsRef = useRef<Map<string, AnimationAction>>(new Map());
  const snapshotRef = useRef<ReturnType<typeof snapshotPose>>([]);
  /** Written only by the mixer build below: the binding it plays, until teardown. */
  const boundRef = useRef<BoundClips | null>(null);
  const rebindKey = useRebindKey(boundRef);
  useEffect(() => {
    if (!isActive || !driver || program.length === 0) return;
    const bound = driver.bind();
    boundRef.current = bound;
    const { clips, targets } = bound;
    const mixer = new AnimationMixer(driver.object);
    const actions = new Map<string, AnimationAction>();
    const clipsByName = firstBy(clips, (each) => each.name);
    for (const { clip } of program) {
      const found = clipsByName.get(clip);
      if (!found) continue;
      actions.set(clip, mixer.clipAction(found));
    }
    mixerRef.current = mixer;
    actionsRef.current = actions;
    snapshotRef.current = snapshotPose(targets);
    return () => {
      mixer.stopAllAction();
      releaseStoppedMixerOutputs(actions);
      restoreSnapshot(snapshotRef.current);
      mixerRef.current = null;
      actionsRef.current = new Map();
      snapshotRef.current = [];
      boundRef.current = null;
    };
  }, [isActive, driver, program, rebindKey]);

  // Thin adapter: build the stepPlayback input from refs, call the pure reducer, then actuate
  // its command on N weighted actions. Blend weighting stays here, out of usePlaybackLoop, until
  // a second weighted driver exists (ADR-0011/0014/0015/0019).
  const prevStateRef = useRef<PlayState>('stopped');
  // From 0, so a playhead set before the mount counts as set on the first frame that plays.
  const prevSeeksRef = useRef(0);
  /** Written only by the frame below: the mixer it last drove. */
  const prevMixerRef = useRef<AnimationMixer | null>(null);
  /** Written only by the frame below, and empty while stopped: where it last drew each clip. */
  const drawnRef = useRef(new Map<string, DrawnPlayhead>());
  /** Written only by the frame below: the override the actions of its mixer loop under. */
  const prevLoopOverrideRef = useRef(transport.loopOverride);
  const writePose = useWriteMixerPose();
  /** Written only by the frame below: the step the mixer update of the same frame advances by. */
  const frameDeltaRef = useRef(0);
  const advanceMixer = useCallback(
    () => mixerRef.current?.update(frameDeltaRef.current * transport.playbackSpeed),
    [transport.playbackSpeed]
  );
  const setLoop = useCallback(
    (action: AnimationAction) => applyLoopOverride(action, transport.loopOverride),
    [transport.loopOverride]
  );
  const switchLoop = useCallback((action: AnimationAction) => switchLoopForward(action, setLoop), [setLoop]);
  const seekMixer = useCallback(() => mixerRef.current?.update(0), []);
  const restoreMixer = useCallback(() => {
    mixerRef.current?.stopAllAction();
    restoreSnapshot(snapshotRef.current);
  }, []);

  useFrame((_, delta) => {
    const mixer = mixerRef.current;
    const state: PlayState = isActive ? transport.playState : 'stopped';
    const drawn = drawnRef.current;
    if (state === 'stopped') drawn.clear();
    if (!mixer) {
      prevStateRef.current = state;
      return;
    }
    const isNewMixer = mixer !== prevMixerRef.current;
    const mixerRebuilt = prevMixerRef.current !== null && isNewMixer;
    prevMixerRef.current = mixer;
    const actions = actionsRef.current;
    if (isNewMixer || transport.loopOverride !== prevLoopOverrideRef.current) actions.forEach(switchLoop);
    prevLoopOverrideRef.current = transport.loopOverride;
    frameDeltaRef.current = delta;

    const isPlayheadSet = transport.seeks !== prevSeeksRef.current;
    // A stopped tree draws no seek, so the play that follows starts from it.
    if (state !== 'stopped') prevSeeksRef.current = transport.seeks;
    if (mixerRebuilt) standWhereDrawn(program, actions, drawn, transport.time);

    const liveTime = dominantActionTime(dominant, actions);
    const step = stepPlayback({
      prevState: prevStateRef.current,
      state,
      // NaN samples a rebuilt mixer once. A pause reports one clip's time, which moves no other clip.
      prevTime: mixerRebuilt ? Number.NaN : transport.time,
      transportTime: transport.time,
      clipChanged: false,
      isPlayheadSet,
    });

    if (step.flushTime && liveTime !== null) {
      transport.reportTime(liveTime, { immediate: true });
    }

    switch (step.command) {
      case 'ensure-playing': {
        for (let i = 0; i < program.length; i++) {
          const { clip, weight, timeScale } = program[i]!;
          const action = actions.get(clip);
          if (!action) continue;
          if (isPlayheadSet) seekOnPass(action, transport.time, { weight, timeScale });
          // The weight and the time scale are authored parameters, so only a start or a seek sets them.
          if (!action.isRunning()) startAction(action, { weight, timeScale });
        }
        writePose(
          actions,
          advanceMixer,
          isPlayheadSet ? undefined : delta * Math.abs(transport.playbackSpeed)
        );
        actions.forEach(noteDrawn, drawn);
        const dominantTime = dominantActionTime(dominant, actions);
        if (dominantTime !== null) transport.reportTime(dominantTime);
        break;
      }
      case 'seek': {
        // Re-apply each clip's blend weight on seek: a freshly play()-ed
        // action defaults to weight 1, which would over-blend the pose.
        for (let i = 0; i < program.length; i++) {
          const { clip, weight, timeScale } = program[i]!;
          const action = actions.get(clip);
          if (!action) continue;
          seekOnPass(action, isPlayheadSet ? transport.time : clipTimeOf(action), { weight, timeScale });
        }
        writePose(actions, seekMixer);
        actions.forEach(noteDrawn, drawn);
        break;
      }
      case 'hold-paused': {
        actions.forEach(pauseAction);
        break;
      }
      case 'stop-and-restore': {
        writePose(actions, restoreMixer);
        break;
      }
      case 'none': {
        break;
      }
    }

    prevStateRef.current = state;
  });

  return (
    <group name={node.name} {...node3dGroupSpread(transform)} userData={{ nodeType: 'AnimationTree' }}>
      {children}
    </group>
  );
}
