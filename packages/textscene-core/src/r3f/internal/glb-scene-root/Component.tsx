import { useIsUnownedSubtree } from '../../contexts/UnownedSubtreeContext.js';
import { usePhysicalLightUnits } from '../../contexts/ProjectSettingsContext';
import { applyPhysicalLightUnits } from '../../../resources/formats/glb/importedLights';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Group } from 'three';
import type { LiveNode } from '../../../resources/liveNode';
import { useGlb } from '../../../resources/useGlb';
import { MissingResourcePlaceholder } from '../../components/MissingResourcePlaceholder';
import { Node3D } from '../../../nodes/base/node3d/Component';
import { useVisibilityParent } from '../../visibilityRange/VisibilityParentContext';
import { GlbMeshInstances } from './GlbMeshInstances';
import { liveScenePassResults, useLiveScenePass } from '../../liveScenePass';
import { useWorldRoot } from '../../parentSpaceScope';
import { glbFrameSeats, type GlbFrameSeats } from './glbFrameSeats';
import { importedBoneTables, importedPlayerPath } from '../../../resources/formats/glb/godotNodes';
import { useLiveTreeSelection, type SharedLiveTree } from '../../useLiveSceneTree';
import { liveTreeOf } from '../../liveSceneTree';
import { liveNodePatches, sceneAttachments } from '../../liveNodePatches';
import { useAnimatedBonePoses, useBoneTransport } from '../../contexts/AnimatedBonePosesContext';
import { playbackFrames, samePlayback } from '../../../nodes/3d/skeleton/boneattachment3d/attachmentPlayback';
import { isSkeleton3D } from '../../../nodes/3d/skeleton3d/isSkeleton3D';
import { posedSkeletonOf, type PosedSkeleton } from '../../../nodes/3d/skeleton3d/skeletonBindings';
import type { ResourceSnapshot } from '../../../resources/reading';
import { sameEntries } from '../../../utils/sameEntries';
import { prepareGlbJoints } from './glbBonePoses';
import { useCarriedGlbNodes } from './glbCarriedNodes';
import { glbNodeLinks } from './glbNodeLinks';
import { glbNodeMoves, NO_MOVES } from './glbNodeMoves';
import { anchorTopLevelNodes, releaseTopLevelNodes } from './glbTopLevel';
import { writeGlbTransforms } from './glbTransformWriter';
import { hiddenGlbNodes, writeGlbVisibility, type HiddenGlbNodes } from './glbVisibility';
import { useAnimatedGlbVisibility } from './useAnimatedGlbVisibility';
import { useUniqueNamePaths } from '../../useUniqueNames';
import { bindInstanceClips, useInstancingNodeTransform } from './instancingNodeTransform';
import { glbOverridePath, glbLightOverrides, applyGlbNodeOverrides } from './glbNodeOverrides';
import { glbRows, flattenGlbObjects, type GlbObjectEntry } from './glbHierarchy';
import {
  usePlayerTransport,
  useIsActivePath,
  type PlayState,
} from '../../contexts/AnimationTransportContext';
import type { BoundClips } from '../../contexts/AnimationDriverContext';
import { useNodePath } from '../../contexts/NodePathContext';
import { useOptionalSelection } from '../../contexts/SelectionContext';
import { usePlaybackLoop } from '../../animation/usePlaybackLoop';
import { applyLoopOverride } from '../../animation/loopOverride';
import { clipLoopMode } from '../../animation/clipLoopMode';
import { AnimationLoopMode, isLibraryKey } from '../../../godot/scene/animation.js';
import {
  restoreSnapshot,
  snapshotPose,
  subtreeObjects,
  type PoseSnapshot,
} from '../../animation/poseSnapshot';
import { useAnimationDriverMount } from '../../animation/useAnimationDriverMount';
import { useGlbRegistry } from '../../contexts/GlbRegistryContext';
import { pathUnder } from '../../../utils/nodePath';

import { GlbAttachedChildren } from './GlbAttachedChildren';

/** One empty list for a GLB still loading, so each hook keyed on `entries` keeps its memo. */
const NO_ENTRIES: readonly GlbObjectEntry[] = [];
const NOTHING_HIDDEN: HiddenGlbNodes = new Set();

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
    const patches = liveScenePassResults(liveNodePatches, tree, snapshot);
    const bindings = sceneAttachments(tree, snapshot);
    const rigs = new Map<string, PosedSkeleton>();
    const modified = new Set<string>();
    for (const path of joints.bySkeleton.keys()) {
      const link = tree.at(pathUnder(rootPath, path));
      if (!link || !isSkeleton3D(link.step)) continue;
      const rig = posedSkeletonOf(link, tree, patches, bindings);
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

export function GLBSceneRoot({ node, children }: { node: LiveNode; children?: ReactNode }) {
  // The instancing scene's inline override children target nodes inside this GLB, by name, so
  // a baked translation is overridden as in Godot.
  const nodePath = useNodePath();
  const uniquePaths = useUniqueNamePaths(nodePath);
  const visibilityParent = useVisibilityParent();
  const { children: overrides, rawProperties } = node;
  const root = useMemo(
    () => ({ path: nodePath, rawProperties, overrides, visibilityParent }),
    [nodePath, rawProperties, overrides, visibilityParent]
  );
  const result = useGlb(node.isFailedGlb ? undefined : node.glbPath);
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
  const moves = useLiveScenePass(glbNodeMoves, object ? root.path : null) ?? NO_MOVES;
  // The clone is per consumer and stable, so re-applying on a change of its inputs is enough.
  const prepared = useMemo(() => {
    if (object) {
      // The skeleton edits move a node only from its own place, so no node may stand in world space yet.
      releaseTopLevelNodes(entries);
      applyGlbNodeOverrides(object, overrides, entries, root.rawProperties, seats, worldRoot);
      anchorTopLevelNodes(entries, overrides, worldRoot);
      writeGlbTransforms(entries, overrides, moves);
    }
    if (!tables || root.path === null) return;
    return { joints: prepareGlbJoints(entries), path: root.path };
  }, [object, overrides, entries, root.rawProperties, seats, moves, worldRoot, tables, root.path]);

  useCarriedGlbNodes(entries, root.path, moves, prepared);

  const registryPoses = useAnimatedBonePoses();
  useLayoutEffect(() => {
    if (prepared && inputs) return prepared.joints.follow(prepared.path, registryPoses, inputs.rigs);
  }, [prepared, inputs, registryPoses]);
  const [group, setGroup] = useState<Group | null>(null);
  const instancing = useInstancingNodeTransform(node, object, group);

  const links = useMemo(
    () => (object ? glbNodeLinks(entries, root, uniquePaths) : []),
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

  const hidden = useMemo(
    () => (object ? hiddenGlbNodes(object, entries, overrides) : NOTHING_HIDDEN),
    [object, entries, overrides]
  );

  const pushedVisible = useAnimatedGlbVisibility(entries, root.path);
  useLayoutEffect(() => {
    if (object) writeGlbVisibility(object, entries, hidden, pushedVisible);
  }, [object, entries, hidden, pushedVisible]);

  // The imported AnimationPlayer holds the clips, so selecting it, not the GLB root, starts the driver.
  const playerPath = object ? importedPlayerPath(object) : null;
  const animationPlayerPath =
    nodePath !== null && playerPath !== null ? pathUnder(nodePath, playerPath) : null;
  const transport = usePlayerTransport(animationPlayerPath);
  const isActive = useIsActivePath(animationPlayerPath);

  const { clips, durations, loops } = useMemo(() => {
    const list = object?.animations ?? [];
    return {
      clips: list,
      durations: Object.fromEntries(list.map((c) => [c.name, c.duration])),
      loops: Object.fromEntries(list.map((c) => [c.name, clipLoopMode(c) !== AnimationLoopMode.NONE])),
    };
  }, [object]);

  // The clips come from the glTF file alone, so a library the scene adds to its AnimationPlayer is unread.
  const hasUnreadClips = overrides.some(
    (override) =>
      glbOverridePath(override) === playerPath && Object.keys(override.rawProperties).some(isLibraryKey)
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
  // Every target is in the glTF's own subtree or holds it, so nothing is missing.
  const bind = useCallback((): BoundClips => {
    if (!object || !group) return { clips: [], targets: [], isStale: () => false };
    const onJoints = mixed ? mixed.bind(clips) : prepareGlbJoints(entries).bindClips(clips);
    const below = subtreeObjects(object);
    return {
      clips: bindInstanceClips(onJoints, object, entries, group),
      targets: [group, ...(mixed ? below.filter((target) => !mixed.driven.has(target)) : below)],
      isStale: () => false,
    };
  }, [clips, object, group, entries, mixed]);

  const { mixerRef, actionsRef } = useAnimationDriverMount({
    // Always passed, so the AnimationDriverRegistry entry exists whatever the selection, and an
    // AnimationTree whose `anim_player` resolves here can root its mixer. The hook gates the
    // mixer build on isActive.
    object: object ? group : null,
    clips,
    hasUnreadClips,
    bind,
    // Not the path of the GLB root: the `anim_player` of an AnimationTree names the imported player.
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
    configureAction: (action) => applyLoopOverride(action, transport.loopOverride),
    reconfigureKey: transport.loopOverride,
    reportTime: transport.reportTime,
    restore,
  });

  // The host transform also applies to its own children while the file is loading.
  return (
    <Node3D node={instancing} ref={setGroup}>
      {node.isFailedGlb || result.status === 'unavailable' ? (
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
