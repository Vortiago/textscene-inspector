/**
 * The root `createSceneProcessor` synthesises for a `.glb` or `.gltf` PackedScene. It loads the
 * GLB through `useGlb(path)`, renders it as a `<primitive>`, and drives its clips
 * (ADR-0012) through a `THREE.AnimationMixer` rooted on the GLB object, since the clips bind to
 * the GLB's own node names.
 */
import { useIsUnownedSubtree } from '../../contexts/UnownedSubtreeContext.js';
import { usePhysicalLightUnits } from '../../contexts/ProjectSettingsContext';
import { applyPhysicalLightUnits } from '../../../resources/formats/glb/importedLights';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { NodeComponentProps } from '../../NodeComponentRegistry';
import { useGlb } from '../../../resources/useGlb';
import { MissingResourcePlaceholder } from '../../components/MissingResourcePlaceholder';
import { Node3D } from '../../../nodes/base/node3d/Component';
import { parseNode3D } from '../../../nodes/base/node3d/parser';
import { visibilityParentOf } from '../../../godot/scene/visibilityParent';
import { useVisibilityParent } from '../../visibilityRange/VisibilityParentContext';
import { GlbMeshInstances } from './GlbMeshInstances';
import { liveScenePassResults } from '../../liveScenePass';
import { useWorldRoot } from '../../parentSpaceScope';
import { glbFrameSeats, type GlbFrameSeats } from './glbFrameSeats';
import { importedBoneTables } from '../../../resources/formats/glb/godotNodes';
import { useLiveTreeSelection, type SharedLiveTree } from '../../useLiveSceneTree';
import { liveTreeOf } from '../../liveSceneTree';
import { liveNodePatches, sceneAttachments } from '../../liveNodePatches';
import { useAnimatedBonePoses, useBoneTransport } from '../../contexts/AnimatedBonePosesContext';
import { playbackFrames, samePlayback } from '../../../nodes/3d/skeleton/boneattachment3d/attachmentPlayback';
import { isSkeleton3D } from '../../../nodes/3d/skeleton3d/isSkeleton3D';
import { posedSkeletonOf, type PosedSkeleton } from '../../../nodes/3d/skeleton3d/skeletonBindings';
import type { ResourceSnapshot } from '../../../resources/reading';
import { sameEntries } from '../../../utils/sameEntries';
import { poseTree } from './glbPoseTree';
import { prepareGlbJoints } from './glbBonePoses';
import { frameMembers } from './glbFrameOverrides';
import { glbNodeLinks } from './glbNodeLinks';
import { useAnimatedGlbVisibility } from './useAnimatedGlbVisibility';
import { useUniqueNamePaths } from '../../useUniqueNames';
import { useInstancingNodeTransform } from './instancingNodeTransform';
import {
  glbLightOverrides,
  applyGlbNodeOverrides,
  hiddenGlbFramePaths,
  hiddenGlbObjects,
} from './glbNodeOverrides';
import { glbRows, flattenGlbObjects, GLB_ANIMATION_PLAYER_NAME, type GlbObjectEntry } from './glbHierarchy';
import {
  usePlayerTransport,
  useIsActivePath,
  type PlayState,
} from '../../contexts/AnimationTransportContext';
import { useNodePath } from '../../contexts/NodePathContext';
import { useOptionalSelection } from '../../contexts/SelectionContext';
import { usePlaybackLoop } from '../../animation/usePlaybackLoop';
import { applyLoopOverride, loopSettingsFor } from '../../animation/loopOverride';
import { importedLoopMode } from '../../../resources/formats/glb/importedLoopMode';
import { AnimationLoopMode } from '../../../godot/scene/animation.js';
import {
  restoreSnapshot,
  snapshotPose,
  subtreeObjects,
  type PoseSnapshot,
} from '../../animation/poseSnapshot';
import { useAnimationDriverMount } from '../../animation/useAnimationDriverMount';
import { isLibraryKey } from '../../../nodes/animation/animationplayer/animationResolver';
import { useGlbRegistry } from '../../contexts/GlbRegistryContext';
import { pathUnder } from '../../../utils/nodePath';

import { GlbAttachedChildren } from './GlbAttachedChildren';

/** One empty list for a GLB still loading, so each hook keyed on `entries` keeps its memo. */
const NO_ENTRIES: readonly GlbObjectEntry[] = [];

interface GLBSceneRootProperties {
  /** The ExtResource's `res://` path to the .glb or .gltf file, verbatim. */
  glbPath: string;
}

interface PoseInputs {
  playback?: ReturnType<typeof playbackFrames>;
  seats: GlbFrameSeats;
  rigs: ReadonlyMap<string, PosedSkeleton>;
}

function samePoseInputs(previous: PoseInputs, next: PoseInputs) {
  return (
    previous.seats === next.seats &&
    sameEntries(previous.rigs, next.rigs) &&
    (previous.playback && next.playback
      ? samePlayback(previous.playback, next.playback)
      : previous.playback === next.playback)
  );
}

function poseInputs(rootPath: string, joints: ReturnType<typeof prepareGlbJoints>) {
  let tracks: string[] | undefined;
  return ({ roots, ctx }: SharedLiveTree, snapshot: ResourceSnapshot) => {
    const tree = liveTreeOf(roots, ctx);
    const seats = liveScenePassResults(glbFrameSeats, tree, snapshot).get(rootPath);
    if (!seats) return undefined;
    const projected = poseTree(tree);
    const patches = liveScenePassResults(liveNodePatches, tree, snapshot);
    const bindings = sceneAttachments(tree, snapshot);
    const rigs = new Map<string, PosedSkeleton>();
    const modified = new Set<string>();
    for (const path of joints.bySkeleton.keys()) {
      const link = projected.at(pathUnder(rootPath, path));
      if (!link || !isSkeleton3D(link.step)) continue;
      const rig = posedSkeletonOf(link, projected, patches, bindings);
      rigs.set(link.path, rig);
      if (rig.hasModifiers) modified.add(link.path);
    }
    if (modified.size && joints.hasAnimations) tracks ??= [...joints.spatialTracks(rootPath).keys()];
    const playback =
      modified.size && tracks && (tracks.length || bindings.bindings.size)
        ? playbackFrames(tree, snapshot, modified, tracks, rigs)
        : undefined;
    return { seats, rigs, playback };
  };
}

export function GLBSceneRoot({ node, children }: NodeComponentProps) {
  // createSceneProcessor fills `properties` as a Record, so cast through unknown.
  const props = node.properties as unknown as GLBSceneRootProperties;

  // The instancing scene's inline override children target nodes inside this GLB, by name, so
  // a baked translation is overridden as in Godot.
  const nodePath = useNodePath();
  const uniquePaths = useUniqueNamePaths(nodePath);
  const inherited = useVisibilityParent();
  const { children: overrides, name, rawProperties } = node;
  const root = useMemo(() => {
    const own = parseNode3D({ type: 'node', attributes: { name } }, rawProperties).visibility_parent;
    return {
      path: nodePath,
      rawProperties,
      overrides,
      visibilityParent: nodePath === null ? null : visibilityParentOf(nodePath, own, inherited, uniquePaths),
    };
  }, [nodePath, name, rawProperties, overrides, inherited, uniquePaths]);
  const result = useGlb(props.glbPath);
  const object = result.value;

  // One flattening of the clone, shared by selection, visibility, overrides and material slots.
  const entries = object ? flattenGlbObjects(object) : NO_ENTRIES;

  const physical = usePhysicalLightUnits();
  useLayoutEffect(() => {
    if (!physical || !object) return;
    const writes = glbLightOverrides(object, entries, root.rawProperties, overrides);
    return applyPhysicalLightUnits(writes);
  }, [object, entries, physical, root.rawProperties, overrides]);
  const worldRoot = useWorldRoot();
  const tables = object && importedBoneTables(object);
  const select = useMemo(
    () => (tables && root.path !== null ? poseInputs(root.path, prepareGlbJoints(entries)) : null),
    [tables, root.path, entries]
  );
  const inputs = useLiveTreeSelection(select, samePoseInputs);
  const seats = inputs?.seats;
  // The clone is per consumer and stable, so re-applying on a change of its inputs is enough.
  const prepared = useMemo(() => {
    if (object) applyGlbNodeOverrides(object, overrides, entries, root.rawProperties, seats, worldRoot);
    if (!tables || root.path === null) return;
    return { joints: prepareGlbJoints(entries), path: root.path };
  }, [object, overrides, entries, root.rawProperties, seats, worldRoot, tables, root.path]);

  const registryPoses = useAnimatedBonePoses();
  useLayoutEffect(() => {
    if (prepared && inputs) return prepared.joints.follow(prepared.path, registryPoses, inputs.rigs);
  }, [prepared, inputs, registryPoses]);
  useInstancingNodeTransform(object, node);

  const links = useMemo(
    () => (object ? glbNodeLinks(object, entries, root, uniquePaths) : []),
    [object, entries, root, uniquePaths]
  );

  const rows = glbRows(entries, root.overrides);
  const registry = useGlbRegistry();
  const selection = useOptionalSelection();

  const isUnowned = useIsUnownedSubtree();
  useLayoutEffect(() => {
    if (!object || !selection || nodePath === null) return;
    return registry.register(nodePath, rows, isUnowned ? undefined : selection);
  }, [object, registry, rows, isUnowned, nodePath, selection]);

  // One `visible` for the overrides and the effect below, which would otherwise show an authored hidden node.
  const overrideHidden = useMemo(
    () => (object ? hiddenGlbObjects(object, entries, overrides) : new Set<THREE.Object3D>()),
    [object, entries, overrides]
  );

  const overrideHiddenFrames = useMemo(() => hiddenGlbFramePaths(entries, overrides), [entries, overrides]);

  // A pushed `visible` track writes the property an override writes, so it takes its place. A node
  // draws when its own value and the value of each Skeleton3D and BoneAttachment3D above it say so.
  const animatedVisible = useAnimatedGlbVisibility(entries, root.path);
  const frames = useMemo(() => frameMembers(entries), [entries]);
  useEffect(() => {
    const hiddenByFrame = new Set<THREE.Object3D>();
    for (const { frame, below } of frames) {
      const isShown = animatedVisible.get(frame.path) ?? !overrideHiddenFrames.has(frame.path);
      if (!isShown) for (const object of below) hiddenByFrame.add(object);
    }
    for (const { object: obj } of entries) {
      const isShown = animatedVisible.get(obj) ?? !overrideHidden.has(obj);
      obj.visible = isShown && !hiddenByFrame.has(obj);
    }
    for (const { frame } of frames) if (frame.group) frame.group.visible = !hiddenByFrame.has(frame.group);
  }, [entries, frames, overrideHidden, overrideHiddenFrames, animatedVisible]);

  // As in Godot, a GLB's clips live on an `AnimationPlayer` child that `glbSceneRootChildren`
  // synthesises, so selecting that child, not the GLB root, activates the driver.
  const animationPlayerPath = nodePath !== null ? pathUnder(nodePath, GLB_ANIMATION_PLAYER_NAME) : null;
  const transport = usePlayerTransport(animationPlayerPath);
  const isActive = useIsActivePath(animationPlayerPath);

  const { clips, durations, loops } = useMemo(() => {
    const list = object?.animations ?? [];
    return {
      clips: list,
      durations: Object.fromEntries(list.map((c) => [c.name, c.duration])),
      loops: Object.fromEntries(list.map((c) => [c.name, importedLoopMode(c) !== AnimationLoopMode.NONE])),
    };
  }, [object]);

  // The clips come from the glTF file alone, so a library the scene adds to its AnimationPlayer is unread.
  const hasUnreadClips = overrides.some(
    ({ name, rawProperties }) =>
      name === GLB_ANIMATION_PLAYER_NAME && Object.keys(rawProperties).some(isLibraryKey)
  );

  const transportPoses = useBoneTransport();
  const mixed = useMemo(
    () =>
      prepared && inputs
        ? prepared.joints.mixerBindings(prepared.path, transportPoses, inputs.rigs, inputs.playback)
        : undefined,
    [prepared, inputs, transportPoses]
  );
  // A full-subtree snapshot (poseSnapshot.ts), since skeletal and blended clips touch any bone.
  // AnimationPlayer snapshots only its tracks. glTF clips come named for three's own binding.
  const snapshotRef = useRef<PoseSnapshot[]>([]);
  const restore = useCallback(() => restoreSnapshot(snapshotRef.current), []);
  const bind = useCallback(
    // Every target is in the glTF's own subtree, which arrives whole, so nothing is missing.
    () => ({
      clips: mixed ? mixed.bind(clips) : prepareGlbJoints(entries).bindClips(clips),
      targets: object
        ? mixed
          ? subtreeObjects(object).filter((target) => !mixed.driven.has(target))
          : subtreeObjects(object)
        : [],
      isStale: () => false,
    }),
    [clips, object, entries, mixed]
  );

  const { mixerRef, actionsRef } = useAnimationDriverMount({
    // Always passed, so the AnimationDriverRegistry entry exists whatever the selection, and an
    // AnimationTree whose `anim_player` resolves here can root its mixer. The hook gates the
    // mixer build on isActive.
    object: object ?? null,
    clips,
    hasUnreadClips,
    bind,
    // The synthesised AnimationPlayer path, not the GLB root, so an AnimationTree resolving
    // `anim_player` here finds the object and its clips.
    nodePath: animationPlayerPath,
    isActive,
    durations,
    loops,
    onMixerBuilt: useCallback((targets) => {
      snapshotRef.current = snapshotPose(targets);
    }, []),
    restore,
  });

  // An inactive driver is 'stopped', so it never touches the scene and restores the authored
  // pose when it loses selection.
  const effectiveState: PlayState = isActive ? transport.playState : 'stopped';
  usePlaybackLoop({
    playState: effectiveState,
    selectedClip: isActive ? transport.selectedClip : null,
    transportTime: transport.time,
    seeks: transport.seeks,
    speedScale: transport.playbackSpeed,
    mixerRef,
    actionsRef,
    // 'auto' keeps the loop mode Godot's importer gave the clip. The preview loop override can
    // force one clamped pass or a repeat.
    configureAction: (action) =>
      applyLoopOverride(action, transport.loopOverride, loopSettingsFor(importedLoopMode(action.getClip()))),
    reconfigureKey: transport.loopOverride,
    reportTime: transport.reportTime,
    restore,
  });

  // The host transform also applies to its own children while the file is loading.
  return (
    <Node3D node={node}>
      {result.status === 'unavailable' ? (
        <MissingResourcePlaceholder shape="box" />
      ) : (
        object && (
          <primitive object={object}>
            {mixed && <primitive object={mixed.group} />}
            <GlbMeshInstances object={object} links={links} root={root} />
            <GlbAttachedChildren entries={entries} links={links} root={root} />
          </primitive>
        )
      )}
      {children}
    </Node3D>
  );
}
