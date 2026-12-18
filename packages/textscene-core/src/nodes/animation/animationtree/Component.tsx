/**
 * <AnimationTree>: an invisible node that drives another driver's clips through a blend tree or
 * state machine (ADR-0019). It renders an empty group, so it appears in the scene tree and its
 * children keep their transforms. It loads stopped, the user starts play, and stop or deselect
 * restores the authored pose.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { AnimationMixer, type AnimationAction, type AnimationClip } from 'three';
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
import { startAction, seekAction } from '../../../r3f/animation/actionHelpers';
import { snapshotPose, restoreSnapshot } from '../../../r3f/animation/poseSnapshot';
import { resolveTreeRoot } from './treeResources';
import { evaluateTree } from './evaluateTree';
import { resolveAnimPlayerPath } from './resolveAnimPlayer';
import { dominantActionTime, dominantClip } from './dominantClip';
import type { AnimationTreeProperties } from './types';

/** @perFrame */
/** The first clip of each name, as `find` by name picks it. */
function firstClipByName(clips: readonly AnimationClip[]): Map<string, AnimationClip> {
  const byName = new Map<string, AnimationClip>();
  for (const clip of clips) if (!byName.has(clip.name)) byName.set(clip.name, clip);
  return byName;
}

function pauseAction(action: AnimationAction): void {
  action.paused = true;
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
  const program = useMemo(() => {
    const root = resolveTreeRoot(properties.tree_root, internalResources);
    return evaluateTree(root, properties.parameters);
  }, [properties.tree_root, properties.parameters, internalResources]);

  // Resolve `anim_player` to a node path and look up the driver there.
  const treeNames = useUniqueNamePaths(nodePath);
  const targetPath = useMemo(
    () => (nodePath === null ? null : resolveAnimPlayerPath(nodePath, properties.anim_player, treeNames)),
    [nodePath, properties.anim_player, treeNames]
  );
  const driver = useAnimationDriver(targetPath);

  // Honour `active` (Godot only processes an active tree) and selection-driven
  // transport (ADR-0012): drive only while this is the selected, active node.
  const isActive = properties.active && isDriven;

  // The Animation tab and scrubber show the dominant clip while selected.
  const dominant = useMemo(() => dominantClip(program), [program]);
  // Scrubber length = the longest active clip (a blend can mix clips of
  // different lengths; clamping to the dominant's would cut seeks short).
  // Memoised: the transport re-renders this component every frame while playing
  // (reportTime → setTime), so avoid re-scanning the clip list then.
  const scrubberDuration = useMemo(() => {
    if (!driver) return 0;
    const clipsByName = firstClipByName(driver.clips);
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
    });
  }, [isActive, dominant, scrubberDuration, registerPlayer]);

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
    const clipsByName = firstClipByName(clips);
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
  const prevTimeRef = useRef(0);
  /** Written only by the frame below: the mixer it last drove. */
  const prevMixerRef = useRef<AnimationMixer | null>(null);
  const writePose = useWriteMixerPose();
  /** Written only by the frame below: the step the mixer update of the same frame advances by. */
  const frameDeltaRef = useRef(0);
  const advanceMixer = useCallback(
    () => mixerRef.current?.update(frameDeltaRef.current * transport.playbackSpeed),
    [transport.playbackSpeed]
  );
  const seekMixer = useCallback(() => mixerRef.current?.update(0), []);
  const restoreMixer = useCallback(() => {
    mixerRef.current?.stopAllAction();
    restoreSnapshot(snapshotRef.current);
  }, []);

  useFrame((_, delta) => {
    const mixer = mixerRef.current;
    const state: PlayState = isActive ? transport.playState : 'stopped';
    if (!mixer) {
      prevStateRef.current = state;
      return;
    }
    // A rebuilt mixer holds fresh actions at time 0, so it resumes from the transport.
    const mixerRebuilt = prevMixerRef.current !== null && mixer !== prevMixerRef.current;
    prevMixerRef.current = mixer;
    const actions = actionsRef.current;
    frameDeltaRef.current = delta;

    const liveTime = dominantActionTime(dominant, actions);
    const step = stepPlayback({
      prevState: prevStateRef.current,
      state,
      // NaN differs from every time, so a paused rebuild samples its new actions once.
      prevTime: mixerRebuilt ? Number.NaN : prevTimeRef.current,
      transportTime: transport.time,
      liveTime,
      clipChanged: false,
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
          if (!action.isRunning()) {
            // Weights/time scales are static (authored parameter state), so set
            // them once when the action starts rather than every frame.
            startAction(action, { weight, timeScale });
            if (mixerRebuilt) action.time = transport.time;
          }
        }
        // The global preview speed multiplier applies here too. The loop override does not: a
        // blend program drives N weighted actions with their own timeScale and weight, and Godot
        // has no single loop mode for a blend tree or state machine preview.
        writePose(actions, advanceMixer);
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
          seekAction(action, transport.time, { weight, timeScale });
        }
        writePose(actions, seekMixer);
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
    prevTimeRef.current = transport.time;
  });

  return (
    <group name={node.name} {...node3dGroupSpread(transform)} userData={{ nodeType: 'AnimationTree' }}>
      {children}
    </group>
  );
}
