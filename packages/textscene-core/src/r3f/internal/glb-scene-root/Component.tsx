import { useIsUnownedSubtree } from '../../contexts/UnownedSubtreeContext.js';
import { usePhysicalLightUnits } from '../../contexts/ProjectSettingsContext';
import { applyPhysicalLightUnits } from '../../../resources/formats/glb/importedLights';
import { useCallback, useLayoutEffect, useMemo, type ReactNode } from 'react';
import type { LiveNode } from '../../../resources/liveNode';
import { useGlb } from '../../../resources/useGlb';
import { MissingResourcePlaceholder } from '../../components/MissingResourcePlaceholder';
import { Node3D } from '../../../nodes/base/node3d/Component';
import { useVisibilityParent } from '../../visibilityRange/VisibilityParentContext';
import { GlbMeshInstances } from './GlbMeshInstances';
import { liveScenePassResults, useLiveScenePass } from '../../liveScenePass';
import { ParentTypeProvider, useWorldRoot } from '../../parentSpaceScope';
import { glbFrameSeats, type GlbFrameSeats } from './glbFrameSeats';
import {
  importedBoneTables,
  importedPlayerPath,
  importedRootClass,
} from '../../../resources/formats/glb/godotNodes';
import { useLiveTreeSelection, type SharedLiveTree } from '../../useLiveSceneTree';
import { liveTreeOf } from '../../liveSceneTree';
import { liveNodePatches, sceneAttachments } from '../../liveNodePatches';
import { useAnimatedBonePoses, useBoneTransport } from '../../contexts/AnimatedBonePosesContext';
import { playbackFrames, samePlayback } from '../../../nodes/3d/skeleton/boneattachment3d/attachmentPlayback';
import { isActive as readActive } from '../../../nodes/animation/animationplayer/parser';
import { rootMotionTrackOf } from '../../../nodes/animation/animationplayer/rootMotion';
import { isSkeleton3D } from '../../../nodes/3d/skeleton3d/isSkeleton3D';
import { posedSkeletonOf, type PosedSkeleton } from '../../../nodes/3d/skeleton3d/skeletonBindings';
import { overlayPropertyWrites } from '../../../parser/overridePropertyWrites';
import { floatOr } from '../../../parser/valueParsers';
import type { ResourceSnapshot } from '../../../resources/reading';
import { sameEntries } from '../../../utils/sameEntries';
import { clipTargets, prepareGlbJoints } from './glbBonePoses';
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
import { withoutGlbRootMotion } from './glbRootMotion';
import { glbRows, flattenGlbObjects, type GlbObjectEntry } from './glbHierarchy';
import { usePlayerTransport, useIsActivePath } from '../../contexts/AnimationTransportContext';
import type { BoundClips } from '../../contexts/AnimationDriverContext';
import { useNodePath } from '../../contexts/NodePathContext';
import { useOptionalSelection } from '../../contexts/SelectionContext';
import { useClipPlayback } from '../../animation/clipPlayback/useClipPlayback';
import { useClipRig } from '../../animation/clipPlayback/useClipRig';
import { clipLoopMode } from '../../animation/clipLoopMode';
import { AnimationLoopMode, isLibraryKey } from '../../../godot/scene/animation.js';
import { subtreeObjects } from '../../animation/poseSnapshot';
import { usePlayerRegistration } from '../../animation/usePlayerRegistration';
import { usePublishedDriver } from '../../animation/usePublishedDriver';
import { useGlbRegistry } from '../../contexts/GlbRegistryContext';
import { pathUnder } from '../../../utils/nodePath';

import { GlbAttachedChildren } from './GlbAttachedChildren';
import { GlbBoneGizmos } from './GlbBoneGizmos';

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

/** What the instancing scene sets on the imported AnimationPlayer at `playerPath`. */
function readPlayerOverrides(overrides: readonly LiveNode[], playerPath: string | null) {
  const properties = overrides
    .filter((node) => node.overridesExistingNode && glbOverridePath(node) === playerPath)
    .map((node) => node.rawProperties)
    .reduce(overlayPropertyWrites, {});
  return {
    // The clips come from the glTF file alone, so a library that the scene adds is unread.
    hasUnreadClips: Object.keys(properties).some(isLibraryKey),
    speedScale: floatOr(properties.speed_scale, 1, 'speed_scale'),
    isMixerActive: readActive(properties),
    rootMotionTrack: rootMotionTrackOf(properties),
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
  const { drawn, group, ref } = useInstancingNodeTransform(node, object);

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

  const {
    hasUnreadClips,
    speedScale,
    isMixerActive,
    rootMotionTrack: ownRootMotion,
  } = useMemo(() => readPlayerOverrides(overrides, playerPath), [overrides, playerPath]);

  const transportPoses = useBoneTransport();
  const mixed = useMemo(
    () =>
      prepared && inputs
        ? prepared.joints.mixerBindings(prepared.path, transportPoses, inputs.rigs, inputs.playback)
        : undefined,
    [prepared, inputs, transportPoses]
  );
  // The group is mounted and the glTF arrives whole, so no target is missing.
  const bind = useCallback(
    (rootMotionTrack: string): BoundClips => {
      if (!object || !group) return { clips: [], targets: [], isStale: () => false };
      const played = withoutGlbRootMotion(clips, object, entries, rootMotionTrack);
      const joints = mixed?.bind(played) ?? { clips: prepareGlbJoints(entries).bindClips(played) };
      const bound = bindInstanceClips(joints.clips, object, entries, group);
      const targets = clipTargets([group, ...subtreeObjects(object)], bound);
      return { ...joints, clips: bound, targets, isStale: () => false };
    },
    [clips, object, group, entries, mixed]
  );

  usePlayerRegistration(
    transport.registerPlayer,
    isActive ? { clips: clips.map((c) => c.name), durations, loops, speedScale } : null
  );
  // Not the path of the GLB root: the `anim_player` of an AnimationTree names the imported player.
  const driver = usePublishedDriver(animationPlayerPath, {
    object: object ? group : null,
    clips,
    hasUnreadClips,
    bind,
  });
  const rig = useClipRig(driver, ownRootMotion);
  const program = useMemo(
    () =>
      transport.selectedClip ? [{ clip: transport.selectedClip, weight: 1, timeScale: speedScale }] : [],
    [transport.selectedClip, speedScale]
  );
  useClipPlayback('AnimationPlayer', rig, {
    transport: isActive ? transport : null,
    program,
    isActive: isMixerActive,
  });

  // The host transform also applies to its own children while the file is loading.
  return (
    <Node3D node={drawn} ref={ref}>
      {node.isFailedGlb || result.status === 'unavailable' ? (
        <MissingResourcePlaceholder shape="box" />
      ) : (
        object && (
          <primitive object={object}>
            {mixed && <primitive object={mixed.group} />}
            <GlbMeshInstances object={object} links={links} root={root} />
            <GlbAttachedChildren entries={entries} links={links} root={root} />
            {prepared && inputs && <GlbBoneGizmos entries={entries} prepared={prepared} rigs={inputs.rigs} />}
          </primitive>
        )
      )}
      <ParentTypeProvider value={object ? importedRootClass(object) : node.type}>
        {children}
      </ParentTypeProvider>
    </Node3D>
  );
}
