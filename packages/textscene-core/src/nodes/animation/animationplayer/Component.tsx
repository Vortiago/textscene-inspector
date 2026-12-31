/**
 * <AnimationPlayer>, an invisible node that drives other nodes. Its empty group keeps it in the
 * tree. Each track names its target by scene path, resolved from `root_node` as Godot's `get_node`
 * walks it. It binds that exact object when a driver builds a mixer (ADR-0011). The mixer plays
 * under the scene's AnimationTransport. It loads stopped, and stopping restores what it captured.
 */

import { isSkeleton3D } from '../../3d/skeleton3d/isSkeleton3D';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import type { AnimationClip, Object3D } from 'three';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { node3dGroupSpread, transformFromNode3DProperties } from '../../../r3f/nodeTransform';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { usePlayerTransport, useIsActivePath } from '../../../r3f/contexts/AnimationTransportContext';
import type { BoundClips } from '../../../r3f/contexts/AnimationDriverContext';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';
import { useGlbRegistry } from '../../../r3f/contexts/GlbRegistryContext';
import { useOptionalSelection } from '../../../r3f/contexts/SelectionContext';
import { mixerRelayTargets } from '../../../r3f/animation/mixerRelayTargets.js';
import { isNewWrite } from '../../3d/skeleton3d/poseSample.js';
import type { PlaybackFrame } from '../../../r3f/animation/clipPlayback/clipPlayback';
import { useClipPlayback } from '../../../r3f/animation/clipPlayback/useClipPlayback';
import { useClipRig } from '../../../r3f/animation/clipPlayback/useClipRig';
import { usePlayerRegistration } from '../../../r3f/animation/usePlayerRegistration';
import { usePublishedDriver } from '../../../r3f/animation/usePublishedDriver';
import {
  bindClip,
  splitTrackName,
  trackTargetFinder,
  trackTargetPaths,
} from '../../../r3f/animation/trackTargets';
import { useAnimatedValueRegistry } from '../../../r3f/contexts/AnimatedValueContext';
import { useBoneTransport } from '../../../r3f/contexts/AnimatedBonePosesContext';
import {
  samePlayback,
  attachmentClips,
  type KeptPlayback,
  playbackFrames,
  mixerPlacementInputs,
} from '../../3d/skeleton/boneattachment3d/attachmentPlayback.js';
import type { ResourceSnapshot } from '../../../resources/reading';
import { PushedWriter } from '../../../r3f/animation/pushedWriter';
import { usePushedWrites } from '../../../r3f/animation/usePushedWrites';
import { sameElements } from '../../../utils/sameElements';
import { useUniqueNamePaths } from '../../../r3f/useUniqueNames';
import { liveTreeOf } from '../../../r3f/liveSceneTree';
import { useLiveTreeSelection, type SharedLiveTree } from '../../../r3f/useLiveSceneTree';
import { hasUnreadClips, resolveAnimations } from './animationResolver';
import { resolveAnimationRootPath, resolveTrackScenePath } from './animationRoot';
import { AnimationCallbackModeProcess, AnimationLoopMode } from '../../../godot/scene/animation.js';
import { buildClip } from './clipBuilder';
import { withoutRootMotion } from './rootMotion';
import {
  boneCandidatePaths,
  bonesPushedBy,
  splitTracks,
  valuesPushedBy,
  type DrivenClip,
  type TrackScene,
} from './drivenTracks';

import type { AnimationPlayerProperties } from './types';

interface PlayerClips extends BoundClips {
  readonly targetsByPath: ReadonlyMap<string, Object3D>;
}

export function AnimationPlayer({ node, children }: NodeComponentProps) {
  const properties = node.properties as AnimationPlayerProperties;
  const { internalResources } = useSceneResources();

  // Selection-driven in the editor (ADR-0012), and driven by the scene's calls in a running game.
  const nodePath = useNodePath();
  const isDriven = useIsActivePath(nodePath);

  const transport = usePlayerTransport(
    nodePath,
    properties.callback_mode_process === AnimationCallbackModeProcess.MANUAL
  );

  const transform = useMemo(() => transformFromNode3DProperties(properties), [properties]);

  const animations = useMemo(
    () => resolveAnimations(properties.libraries, internalResources),
    [properties.libraries, internalResources]
  );
  const holdsUnreadClips = useMemo(
    () => hasUnreadClips(node.rawProperties, properties.libraries, internalResources),
    [node.rawProperties, properties.libraries, internalResources]
  );

  // The scene path `root_node` names from this player, or null when it leaves the scene.
  // A `%Name` segment reads the table of the node the walk stands on (node.cpp:1930-1938): the
  // player for `root_node`, the Animation root for each Track.
  const playerNames = useUniqueNamePaths(nodePath);
  const rootPath = useMemo(
    () => (nodePath === null ? null : resolveAnimationRootPath(nodePath, properties.root_node, playerNames)),
    [nodePath, properties.root_node, playerNames]
  );
  const rootNames = useUniqueNamePaths(rootPath);
  const scenePathOf = useCallback(
    (targetPath: string) =>
      rootPath === null ? null : resolveTrackScenePath(rootPath, targetPath, rootNames),
    [rootPath, rootNames]
  );

  // Whether a track path names a Skeleton3D decides if its subname is a bone (`animation_mixer.cpp:795`).
  // Without a scene graph a path with one subname is taken for a bone. The split keys on the
  // answer, not the tree, so a scene that loads elsewhere does not rebuild the mixer.
  const candidates = useMemo(() => boneCandidatePaths(animations, scenePathOf), [animations, scenePathOf]);
  const skeletonsIn = useCallback(
    ({ roots, ctx }: SharedLiveTree) => {
      const tree = liveTreeOf(roots, ctx);
      return candidates.filter((path) => isSkeleton3D(tree.at(path)?.step));
    },
    [candidates]
  );
  const skeletonPaths = useLiveTreeSelection(skeletonsIn, sameElements) ?? candidates;
  const trackScene = useMemo<TrackScene>(() => {
    const skeletons = new Set(skeletonPaths);
    return { scenePathOf, isSkeleton: (scenePath) => skeletons.has(scenePath) };
  }, [scenePathOf, skeletonPaths]);
  const { root_motion_track: ownRootMotion } = properties;
  // The clip templates name each track by its target's scene path, and `bind` turns them into clips.
  const playedUnder = useMemo(() => {
    const played = new Map<string, { driven: DrivenClip[]; clips: AnimationClip[] }>();
    return (rootMotionTrack: string) => {
      const known = played.get(rootMotionTrack);
      if (known) return known;
      const driven = animations.map((a) => splitTracks(withoutRootMotion(a, rootMotionTrack), trackScene));
      const built = { driven, clips: driven.map((d) => buildClip(d.mixer, scenePathOf)) };
      played.set(rootMotionTrack, built);
      return built;
    };
  }, [animations, trackScene, scenePathOf]);
  const { driven, clips } = playedUnder(ownRootMotion);

  const durations = useMemo(
    () => Object.fromEntries(animations.map((a) => [a.name, a.length])),
    [animations]
  );

  // The mixer roots on the scene, the one ancestor of every node a track can name, whether that
  // node nests or escapes its parent (`parentSpaceScope.tsx`). Inside a SubViewport it is the
  // viewport's own scene.
  const mixerRoot = useThree((state) => state.scene);

  const loops = useMemo(
    () => Object.fromEntries(animations.map((a) => [a.name, a.loopMode !== AnimationLoopMode.NONE])),
    [animations]
  );

  // `bind` reads the scene as it stands when a driver builds a mixer, this player's or an
  // AnimationTree's (ADR-0019). A target that mounts later makes the binding stale.
  const nodeObjectMap = useOptionalSelection()?.nodeObjectMap ?? null;
  const registry = useGlbRegistry();
  const bind = useCallback(
    (rootMotionTrack: string): PlayerClips => {
      const { clips: templates } = playedUnder(rootMotionTrack);
      const nodeObjects = nodeObjectMap ?? new Map<string, Object3D>();
      const mounted = nodeObjectMap ? registry : undefined;
      const findTarget = trackTargetFinder(nodeObjects, mounted);
      const targets = new Map<string, Object3D>();
      const paths = trackTargetPaths(templates);
      for (const path of paths) {
        const target = findTarget(path);
        if (target) targets.set(path, target);
      }
      applyGodotEulerOrder(templates, targets);
      return {
        clips: templates.map((clip) => bindClip(clip, targets)),
        targets: [...targets.values()],
        targetsByPath: targets,
        isStale: () => {
          if (!paths.length) return false;
          const current = trackTargetFinder(nodeObjects, mounted);
          return paths.some((path) => current(path) !== (targets.get(path) ?? null));
        },
      };
    },
    [playedUnder, nodeObjectMap, registry]
  );

  const speedScale = properties.speed_scale ?? 1;
  // Godot lists the animations of an inactive player too, so `active` does not gate this.
  usePlayerRegistration(
    transport.registerPlayer,
    isDriven
      ? {
          clips: animations.map((a) => a.name),
          durations,
          autoplay: properties.autoplay || undefined,
          loops,
          speedScale,
        }
      : null
  );
  const driver = usePublishedDriver(nodePath, {
    object: mixerRoot,
    clips,
    hasUnreadClips: holdsUnreadClips,
    bind,
  });
  /** Written only by the bind of this player's own mixer, so an AnimationTree leaves it. */
  const boundTargets = useRef<ReadonlyMap<string, Object3D> | null>(null);
  const ownDriver = useMemo(
    () =>
      driver && {
        ...driver,
        bind: (rootMotionTrack: string) => {
          const bound = bind(rootMotionTrack);
          boundTargets.current = bound.targetsByPath;
          return bound;
        },
      },
    [driver, bind]
  );
  const rig = useClipRig(ownDriver, ownRootMotion);

  // ADR-0016/0017: the value and bone tracks sample at the playhead of the Clip playback.
  const isPlaying = transport.playState === 'playing' || transport.playState === 'paused';
  const drawnClip = useDrawnClip(transport.selectedClip, properties.active);
  const selectedClip = useMemo(
    () => (isDriven ? (driven.find((d) => d.name === drawnClip) ?? null) : null),
    [isDriven, driven, drawnClip]
  );
  const valueClip = useMemo(
    () => (selectedClip && selectedClip.values.length > 0 ? valuesPushedBy(selectedClip) : null),
    [selectedClip]
  );
  const trackedTransforms = useMemo(() => {
    if (!isPlaying || !selectedClip?.bones.length) return;
    const clip = clips.find((clip) => clip.name === selectedClip.name);
    return clip && trackTargetPaths([clip]);
  }, [isPlaying, clips, selectedClip]);
  const selectFrames = useMemo(() => {
    if (!isPlaying || !selectedClip?.bones.length) return null;
    const targets = new Set(selectedClip.bones.map((bone) => bone.skeletonPath));
    return ({ roots, ctx }: SharedLiveTree, snapshot: ResourceSnapshot) =>
      playbackFrames(liveTreeOf(roots, ctx), snapshot, targets, trackedTransforms);
  }, [isPlaying, selectedClip, trackedTransforms]);
  const frames = useLiveTreeSelection(selectFrames, samePlayback);
  const boneTransport = useBoneTransport();
  const boneWriter = useMemo(() => new PushedWriter(boneTransport, isNewWrite), [boneTransport]);
  const mixerTargets = useMemo(() => mixerRelayTargets(boneWriter), [boneWriter]);
  const [keptPlayback] = useState<KeptPlayback>(() => ({ played: new Map() }));
  const placement = useMemo(
    () => mixerPlacementInputs(frames, trackedTransforms),
    [frames, trackedTransforms]
  );
  useLayoutEffect(() => () => mixerTargets.clear(), [mixerTargets, isPlaying, selectedClip]);
  const posesRelays = selectFrames !== null && !!selectedClip?.mixer.tracks.length;
  const relayPaths = placement?.paths ?? null;
  const aroundMove = useMemo(
    (): PlaybackFrame['around'] =>
      posesRelays
        ? (clip, move) => mixerTargets.move(clip, relayPaths, boundTargets.current!, move)
        : undefined,
    [posesRelays, relayPaths, mixerTargets]
  );
  const program = useMemo(
    () =>
      transport.selectedClip ? [{ clip: transport.selectedClip, weight: 1, timeScale: speedScale }] : [],
    [transport.selectedClip, speedScale]
  );
  const drivingTransport = isDriven ? transport : null;
  const playback = useClipPlayback('AnimationPlayer', rig, {
    transport: drivingTransport,
    program,
    around: aroundMove,
    // animation_mixer.cpp:446-455
    isActive: properties.active,
  });

  const projectBones = useMemo(
    () =>
      selectFrames && selectedClip
        ? attachmentClips(bonesPushedBy(selectedClip, keptPlayback.played), mixerTargets, keptPlayback)
        : null,
    [selectFrames, selectedClip, mixerTargets, keptPlayback]
  );
  const boneClip = useMemo(
    () => projectBones?.(frames, placement) ?? null,
    [projectBones, frames, placement]
  );
  const animatedValues = useAnimatedValueRegistry();
  const valueWriter = useMemo(() => new PushedWriter(animatedValues), [animatedValues]);
  usePushedWrites(valueWriter, valueClip, playback, drivingTransport);
  usePushedWrites(boneWriter, boneClip, playback, drivingTransport);

  return (
    <group name={node.name} {...node3dGroupSpread(transform)} userData={{ nodeType: 'AnimationPlayer' }}>
      {children}
    </group>
  );
}

/** An inactive player holds the clip it drew, so its pushed tracks stay on the clip of its mixer. */
function useDrawnClip(selected: string | null, isActive: boolean): string | null {
  const [drawn, setDrawn] = useState(selected);
  if (!isActive) return drawn;
  if (drawn !== selected) setDrawn(selected);
  return selected;
}

/**
 * Reorder every rotation-track target to Godot's YXZ Euler order, preserving the current orientation
 * (`Euler.reorder`), so multi-axis Euler rotations compose as Godot's do. A rotation template track
 * is named `<path>.rotation[axis]` (`clipBuilder.ts`).
 */
function applyGodotEulerOrder(clips: readonly AnimationClip[], targets: ReadonlyMap<string, Object3D>): void {
  for (const clip of clips) {
    for (const track of clip.tracks) {
      const { path, property } = splitTrackName(track.name);
      if (property.startsWith('.rotation[')) targets.get(path)?.rotation.reorder('YXZ');
    }
  }
}
