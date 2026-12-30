import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import {
  attachmentClips,
  mixerPlacementInputs,
  type KeptPlayback,
  type playbackFrames,
} from '../../../nodes/3d/skeleton/boneattachment3d/attachmentPlayback';
import type { PushStore } from '../../contexts/pushStore';
import type { PushedClip } from '../../animation/usePushedWrites';
import { isNewWrite, type BoneSample, type BoneTransport } from '../../../nodes/3d/skeleton3d/poseSample';
import {
  ModifierPlayback,
  type BonePose,
  type Bone,
  type BonePoses,
} from '../../../nodes/3d/skeleton3d/skeletonPose';
import {
  bakedBoneScale,
  frameGroupPath,
  godotJoint,
  importedBoneTables,
  godotBoneRest,
  isUnderGodotSkeleton,
  localParts,
} from '../../../resources/formats/glb/godotNodes';
import { nameInClips } from '../../../resources/formats/glb/nameInClips';
import { bakedChildren } from '../../../resources/formats/glb/rootScale';
import { placedMeshFrame } from '../../../resources/formats/glb/skinnedMeshSpace';
import { applyNodeTransform } from '../../nodeTransform';
import { transform3DToMatrix, matrixToTransform3D } from '../../nodeTreeTransforms';
import { pathUnder, parentPathOf } from '../../../utils/nodePath';
import type { BoneAttachmentSeat } from '../../../nodes/3d/skeleton/boneattachment3d/boneAttachmentSeats';
import { vector3Scaled } from '../../../godot/math/vector';
import type { Transform3D } from '../../../godot/math/transform3d';
import type { PosedSkeleton } from '../../../nodes/3d/skeleton3d/skeletonBindings';
import type { AnimatedBonePoseRegistry } from '../../contexts/AnimatedBonePosesContext';
import {
  applyDeclaredPose,
  declaredPoses,
  publishDeclaredPose,
  type AfterMix,
} from '../../animation/declaredPose';
import type { PosePlace } from '../../animation/posePlace';
import { PushedWriter } from '../../animation/pushedWriter';
import {
  trackTargetPaths,
  isJointProperty,
  bindJointTracks,
  type ImportedTransformTarget,
} from '../../animation/trackTargets';
import { bakedLocal, declareRestingPose, glbPose, posedAt, resetBoneContent } from './glbNodeTransform';
import { indexGlbPaths, type GlbFrame } from './glbPathLookup';
import type { GlbObjectEntry } from './glbHierarchy';

interface Joint {
  index: number;
  target: THREE.Object3D;
  units?: number;
  size?: number;
}
interface ImportedJoint extends Joint {
  reset: () => void;
}

/** A BoneAttachment3D group that no joint carries, with the local it rests at. */
export interface SeatedAttachment {
  local: Transform3D;
  write: (local: Transform3D) => void;
}

/** A mixer channel of a bone. Its keys hold the position divided by `units` and the scale times `size`. */
interface JointSample {
  /** The name of its tracks. */
  key: string;
  path: string;
  name: string;
  units: number;
  size: number;
}

interface SampledBone extends JointSample {
  bone: Bone;
}

/** What a driver keeps when an edit binds its clips again. */
interface KeptDriver {
  readonly writer: PushedWriter<BoneTransport>;
  readonly kept: KeptPlayback;
}

/** Split a glTF joint from its content once, before either animation driver binds or takes a snapshot. */
export const prepareGlbJoints = perObject((entries: readonly GlbObjectEntry[]) => {
  const root = entries[0]?.root;
  // Capture the original frame hosts before separating the joints from their content.
  if (root && importedBoneTables(root)) indexGlbPaths(entries);
  const bySkeleton = new Map<string, ImportedJoint[]>();
  const moves: { frame: THREE.Object3D; object: THREE.Object3D }[] = [];
  const animated = root?.animations.length ? new Map<string, ImportedTransformTarget>() : undefined;
  const rootChildren = new Set(root && bakedChildren(root));
  const bakedTargets = new Set<THREE.Object3D>();
  for (const { object } of entries) {
    const frame = placedMeshFrame(object);
    if (frame && object.parent !== frame) moves.push({ frame, object });
    const joint = godotJoint(object);
    if (!joint) {
      // Godot skips transform tracks on a skinned mesh outside the bone table (gltf_document.cpp:5523).
      if (animated && isUnderGodotSkeleton(object)) animated.set(nameInClips(object), 'skip');
      continue;
    }
    const target = jointTarget(object);
    if (rootChildren.has(object)) bakedTargets.add(target);
    if (target !== object) resetBoneContent(object);
    const parts = localParts(target);
    const imported = posedAt(parts);
    const autoUpdate = target.matrixAutoUpdate;
    const reset = () => {
      target.matrixAutoUpdate = autoUpdate;
      publishDeclaredPose(target, imported);
    };
    if (animated) {
      animated.set(nameInClips(object), target);
      reset();
    }
    const joints = bySkeleton.get(joint.skeleton);
    const entry = { target, index: joint.index, reset };
    if (joints) joints.push(entry);
    else bySkeleton.set(joint.skeleton, [entry]);
  }
  // A collapsed parent has no inverse. Move the mesh after every joint has its own object.
  for (const { frame, object } of moves) frame.add(object);
  const moved = new Map([...(root ? clipNodes(root.animations, entries) : []), ...(animated ?? [])]);
  const bindClips = moved.size
    ? perObject((clips: THREE.AnimationClip[]) => clips.map((clip) => bindJointTracks(clip, moved)))
    : unchangedClips;
  const bound = new Map<string, Joint[]>();
  const riders = new Map<BoneAttachmentSeat, (local: Transform3D) => void>();
  const seated = new Map<string, SeatedAttachment>();
  function follow(
    rootPath: string,
    registry: AnimatedBonePoseRegistry,
    rigs: ReadonlyMap<string, PosedSkeleton>
  ) {
    const stops: (() => void)[] = [];
    // During a reload, release the mounted clone only if its binding still owns the sample.
    function listen(
      path: string,
      current: () => boolean,
      write: (sample: BoneSample | null) => void,
      releaseFile?: () => void
    ) {
      let sampled = false;
      const stop = registry.subscribe(path, (sample) => {
        if (!current()) return;
        sampled = sample !== null;
        write(sample);
      });
      stops.push(() => {
        stop();
        if (!current()) return;
        if (releaseFile) releaseFile();
        else if (sampled) write(null);
      });
    }
    for (const [path, imported] of bySkeleton) {
      const frame = indexGlbPaths(entries).frames.get(path);
      if (!frame) continue;
      const scenePath = pathUnder(rootPath, path);
      const rig = rigs.get(scenePath);
      if (!rig) continue;
      const file = rig.posesUnder(null);
      const edited = bound.get(path);
      const joints = edited ?? scaledJoints(frame, imported, bakedTargets);
      // A previous mixer can still restore its snapshot after this layout effect, so declare the new pose.
      const previous =
        file.didWrite && edited ? edited.map(({ target }) => declaredPoses.get(target)!.file) : null;
      if (file.didWrite) writeGlbBonePoses(joints, file);
      const release = () => {
        if (previous) joints.forEach(({ target }, index) => publishDeclaredPose(target, previous[index]!));
        else for (const joint of imported) joint.reset();
      };
      const restore = () => {
        if (edited || file.didWrite) {
          for (const { target } of joints) applyDeclaredPose(target, declaredPoses.get(target)!);
        } else {
          for (const joint of imported) joint.reset();
        }
      };
      listen(
        scenePath,
        () => bound.get(path) === edited,
        (sample) => {
          if (!sample) return restore();
          const poses = rig.posesUnder(sample);
          for (const joint of joints) {
            if (poses.usesPose(joint.index)) writeJoint(joint, poses, joint.target);
          }
        },
        file.didWrite ? release : undefined
      );
    }
    for (const [seat, write] of riders) {
      listen(
        seat.posePath,
        () => riders.get(seat) === write,
        (sample) => write(seat.localUnder(sample))
      );
    }
    return () => stops.forEach((stop) => stop());
  }
  const tracked = perObject(
    (clips: THREE.AnimationClip[]) => new Set(trackTargetPaths(clips, isJointProperty))
  );
  function spatialTracks(rootPath: string) {
    const tracks = new Map<string, THREE.Object3D>();
    if (!animated?.size || !root) return tracks;
    const names = tracked(root.animations);
    for (const [path, { object }] of indexGlbPaths(entries).nodes) {
      const key = nameInClips(object);
      if (names.has(key) && !animated.has(key)) tracks.set(pathUnder(rootPath, path), object);
    }
    return tracks;
  }
  const keptIn = perObject((registry: PushStore<BoneTransport>) =>
    perObject((_place: PosePlace): KeptDriver => ({
      writer: new PushedWriter(registry, isNewWrite),
      kept: { played: new Map() },
    }))
  );
  function mixerBindings(
    rootPath: string,
    registry: PushStore<BoneTransport>,
    rigs: ReadonlyMap<string, PosedSkeleton>,
    frames?: ReturnType<typeof playbackFrames>
  ) {
    if (!animated?.size || !Array.from(rigs.values()).some((rig) => rig.hasModifiers)) return;
    const targets = new Map(moved);
    const channels = new Map<THREE.Object3D, string>();
    for (const key of tracked(root!.animations)) {
      const target = animated.get(key);
      if (target && target !== 'skip') channels.set(target, key);
    }
    let hasJoints = false;
    const group = new THREE.Group();
    const sampled: SampledBone[] = [];
    const scale = bakedBoneScale(root!);
    for (const [path, imported] of bySkeleton) {
      const scenePath = pathUnder(rootPath, path);
      const rig = rigs.get(scenePath);
      if (!rig || (!rig.hasModifiers && !frames?.frames.has(scenePath))) continue;
      const joints = bound.get(path) ?? imported;
      const bones = rig.posesUnder(null).rig.bones;
      for (const { target, index } of joints) {
        hasJoints = true;
        const key = channels.get(target);
        if (!key) continue;
        const bone = bones[index]!;
        const [units, size] = bakedTargets.has(target) ? [1, scale] : [scale, 1];
        sampled.push({ key, path: scenePath, name: bone.name, units, size, bone });
      }
    }
    if (!hasJoints) return;
    group.visible = false;
    group.matrixAutoUpdate = group.matrixWorldAutoUpdate = false;
    const spatial = spatialTracks(rootPath);
    const placement = mixerPlacementInputs(frames, [...spatial.keys()]);
    return {
      group,
      // Each driver has its own samples and writes, so none of them reads the pose of another.
      bind(clips: THREE.AnimationClip[]) {
        // Apart from the final joints, so an unchanged key never reads the edit of the last frame.
        const samples = new Map(sampled.map((bone) => [restingSample(bone), bone]));
        const bound = new Map(targets);
        for (const [sample, { key }] of samples) bound.set(key, sample);
        const own = [...samples.keys()];
        for (const sample of own) group.add(sample);
        const pose = mixedPose(rootPath, keptIn(registry), samples, scale, spatial, frames, placement);
        return {
          clips: clips.map((clip) => bindJointTracks(clip, bound, pose)),
          release: () => void group.remove(...own),
        };
      },
    };
  }
  /** The joints that draw the skeleton at `path`: the ones an override bound, else the imported ones. */
  const jointsOf = (path: string): readonly Joint[] | undefined => bound.get(path) ?? bySkeleton.get(path);
  return {
    bySkeleton,
    jointsOf,
    bindClips,
    bound,
    bakedTargets,
    riders,
    seated,
    follow,
    spatialTracks,
    mixerBindings,
    hasAnimations: !!animated?.size,
  };
});

/** The objects the transform tracks of `clips` move, by track name, each with its resting pose declared. */
function clipNodes(clips: THREE.AnimationClip[], entries: readonly GlbObjectEntry[]) {
  const nodes = new Map<string, THREE.Object3D>();
  const names = new Set(trackTargetPaths(clips, isJointProperty));
  for (const { object } of names.size ? entries : []) {
    const name = nameInClips(object);
    if (!names.has(name) || godotJoint(object)) continue;
    declareRestingPose(object);
    nodes.set(name, object);
  }
  return nodes;
}

/** Those of `objects` that the tracks of `clips` move. */
export function clipTargets(
  objects: readonly THREE.Object3D[],
  clips: readonly THREE.AnimationClip[]
): THREE.Object3D[] {
  const names = new Set(trackTargetPaths(clips));
  return objects.filter(({ name, uuid }) => names.has(name) || names.has(uuid));
}

function restingSample({ bone, units, size }: SampledBone): THREE.Object3D {
  const sample = new THREE.Object3D();
  sample.matrixAutoUpdate = sample.matrixWorldAutoUpdate = false;
  sample.position.copy(bone.position).divideScalar(units);
  sample.quaternion.copy(bone.rotation);
  sample.scale.copy(bone.scale).multiplyScalar(size);
  return sample;
}

function mixedPose(
  rootPath: string,
  keptOf: (place: PosePlace) => KeptDriver,
  samples: ReadonlyMap<THREE.Object3D, JointSample>,
  scale: number,
  spatial: ReadonlyMap<string, THREE.Object3D>,
  frames: ReturnType<typeof playbackFrames> | undefined,
  placement: ReturnType<typeof mixerPlacementInputs>
): AfterMix {
  const readers = new Map<THREE.Object3D | string, string[]>();
  for (const [path, frame] of frames?.frames ?? []) {
    const read = (object: THREE.Object3D | string) => {
      const paths = readers.get(object);
      if (paths) paths.push(path);
      else readers.set(object, [path]);
    };
    for (const source of frame.riderSources()) read(source);
    for (const input of frame.spatialLocals().keys()) {
      const object = spatial.get(input);
      if (object) read(object);
    }
  }
  /** Written only by `write`. */
  let driver: KeptDriver | undefined;
  /** Written only by `write`, which drops it with the pose. */
  let clip: PushedClip<BoneTransport> | undefined;
  const keyed = new Map<string, Map<string, BonePose>>();
  const matrix = new THREE.Matrix4();
  let active: ReadonlyMap<THREE.Object3D, ReadonlySet<string>>;
  const clipOf = ({ kept }: KeptDriver) =>
    attachmentClips(
      {
        name: rootPath,
        sample(_time, out, _back, step) {
          for (const [path, bones] of keyed) {
            let playback = kept.played.get(path);
            if (!playback) kept.played.set(path, (playback = new ModifierPlayback()));
            out.set(path, { bones, playback, step });
          }
        },
      },
      {
        blendsBones: true,
        read(path, base) {
          const object = spatial.get(path);
          const parts = object && active.get(object);
          if (!object || !parts) return;
          const top = parentPathOf(path) === rootPath;
          if (parts.size === 1 && parts.has('.position'))
            return { ...base, origin: vector3Scaled(object.position, top ? 1 : scale) };
          const local = matrixToTransform3D(matrix.compose(object.position, object.quaternion, object.scale));
          return bakedLocal(local, top, 1 / scale);
        },
      },
      kept
    )(frames, placement);
  const includeReaders = (source: THREE.Object3D | string) => {
    for (const path of readers.get(source) ?? []) if (!keyed.has(path)) keyed.set(path, new Map());
  };
  const write: AfterMix['write'] = (channels, place, elapsed) => {
    if (!place) {
      driver?.writer.release();
      clip = undefined;
      return;
    }
    driver = keptOf(place);
    clip ??= clipOf(driver);
    active = channels;
    keyed.clear();
    for (const [sample, parts] of channels) {
      includeReaders(sample);
      const joint = samples.get(sample);
      if (!joint) continue;
      const pose: BonePose = {};
      if (parts.has('.position')) pose.position = [sample.position.clone().multiplyScalar(joint.units)];
      if (parts.has('.quaternion')) pose.rotation = [sample.quaternion.clone()];
      if (parts.has('.scale')) pose.scale = [sample.scale.clone().divideScalar(joint.size)];
      const bones = keyed.get(joint.path) ?? new Map<string, BonePose>();
      bones.set(joint.name, pose);
      keyed.set(joint.path, bones);
    }
    // Each newly included rig may carry another reader. The attachment pass keeps its normal order.
    for (const source of keyed.keys()) includeReaders(source);
    const { writer } = driver;
    const restarts = writer.isEmpty || elapsed === undefined;
    const step = { restarts, delta: restarts ? 0 : elapsed };
    writer.write(clip, 0, false, step, place);
  };
  return {
    write,
    advanceHeld(delta) {
      if (clip) driver?.writer.advanceHeld(clip, 0, false, delta);
    },
  };
}

function unchangedClips(clips: THREE.AnimationClip[]): THREE.AnimationClip[] {
  return clips;
}

type Restore = () => void;

// Match R3F's insertBefore so scene trackers see a restored subtree at its original slot.
function insertAt(parent: THREE.Object3D, index: number, child: THREE.Object3D): void {
  child.removeFromParent();
  parent.children.splice(index, 0, child);
  child.parent = parent;
  child.matrixWorldNeedsUpdate = true;
  child.dispatchEvent({ type: 'added' });
  parent.dispatchEvent({ type: 'childadded', child });
}

export function move(object: THREE.Object3D, parent: THREE.Object3D, undo: Restore[]): void {
  const origin = object.parent!;
  if (origin === parent) return;
  const slot = origin.children.indexOf(object);
  parent.add(object);
  object.matrixWorldNeedsUpdate = true;
  undo.push(() => insertAt(origin, slot, object));
}

/** Godot makes a bone of some glTF nodes that THREE loads as just their mesh, camera or light. */
function jointTarget(object: THREE.Object3D): THREE.Object3D {
  const rest = godotBoneRest(object);
  if (!rest) return object;
  const joint = new THREE.Bone();
  applyNodeTransform(joint, rest);
  const parent = object.parent!;
  insertAt(parent, parent.children.indexOf(object), joint);
  for (const child of object.children.slice()) {
    if (godotJoint(child) || frameGroupPath(child)) joint.add(child);
  }
  // The skinned mesh stays in skeleton space (gltf_document.cpp:5912-5919).
  if (!isUnderGodotSkeleton(object)) joint.add(object);
  return joint;
}

/** Bind the edited hierarchy on each override application. The display walk keeps its original paths. */
export function bindGlbJoints(
  { bySkeleton, bakedTargets }: ReturnType<typeof prepareGlbJoints>,
  frame: GlbFrame,
  bones: readonly Bone[],
  poses: BonePoses,
  undo: Restore[]
): Joint[] {
  const joints = bySkeleton.get(frame.path) ?? [];
  for (const joint of joints) undo.push(joint.reset);
  // A scene can append a bone without changing any imported parent. Give it a joint too.
  const changed =
    poses.rig.order.length > bones.length ||
    joints.some(({ index }) => poses.parentOf(index) !== bones[index]!.parent);
  // The watcher for the previous binding must not restore over the new one on a reused clone.
  const bound = changed ? reparent(joints, frame, poses, bakedTargets, undo) : joints.slice();
  return scaledJoints(frame, bound, bakedTargets);
}

const isRootFrame = ({ entry }: GlbFrame) => entry.object === entry.root;

function scaledJoints(frame: GlbFrame, bound: Joint[], bakedTargets: ReadonlySet<THREE.Object3D>) {
  const bake = bakedBoneScale(frame.entry.root);
  if (bake === 1) return bound;
  // Only the top joint carries THREE's subtree scale. Other positions use its units (rootScale.ts).
  return bound.map(({ index, target }) => {
    const top = bakedTargets.has(target) || (isRootFrame(frame) && target.parent === frame.host);
    return top ? { index, target, size: bake } : { index, target, units: bake };
  });
}

/** A parent of size `size` below `parent`, so a joint keeps the units its imported tracks are in. */
function unitHolder(parent: THREE.Object3D, size: number, undo: Restore[]): THREE.Object3D {
  if (size === 1) return parent;
  const holder = new THREE.Object3D();
  holder.scale.setScalar(size);
  parent.add(holder);
  undo.push(() => holder.removeFromParent());
  return holder;
}

/** Move parents first to avoid cycles. Each track stays local to the edited parent. */
function reparent(
  joints: readonly Joint[],
  frame: GlbFrame,
  poses: BonePoses,
  bakedTargets: ReadonlySet<THREE.Object3D>,
  undo: Restore[]
): Joint[] {
  const bake = bakedBoneScale(frame.entry.root);
  const targets = new Map(joints.map(({ index, target }) => [index, target]));
  const result: Joint[] = [];
  for (const index of poses.rig.order) {
    const parent = targets.get(poses.parentOf(index)) ?? frame.host;
    let target = targets.get(index);
    if (target) {
      const isTop = isRootFrame(frame) && parent === frame.host;
      const size = isTop === bakedTargets.has(target) ? 1 : isTop ? bake : 1 / bake;
      move(target, unitHolder(parent, size, undo), undo);
    } else {
      const added = new THREE.Bone();
      parent.add(added);
      undo.push(() => added.removeFromParent());
      target = added;
      targets.set(index, target);
    }
    result.push({ index, target });
  }
  return result;
}

function restMatrix(poses: BonePoses, index: number, size: number, units: number) {
  if (poses.usesPose(index)) return;
  const rest = poses.rest(index);
  const matrix = transform3DToMatrix(rest);
  if (size !== 1) matrix.scale(new THREE.Vector3(size, size, size));
  if (units !== 1) matrix.setPosition(rest.origin.x / units, rest.origin.y / units, rest.origin.z / units);
  return matrix;
}

function writeJoint({ index, size = 1, units = 1 }: Joint, poses: BonePoses, target: THREE.Object3D) {
  const position = poses.posePosition(index);
  const rotation = poses.poseRotation(index);
  const scale = poses.poseScale(index);
  target.position.set(position.x / units, position.y / units, position.z / units);
  target.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w).normalize();
  target.scale.set(scale.x * size, scale.y * size, scale.z * size);
  target.updateMatrix();
}

export function writeGlbBonePoses(joints: readonly Joint[], poses: BonePoses): void {
  for (const joint of joints) {
    const { index, target, size = 1, units = 1 } = joint;
    // Keep sampling the mixer channels while the joint draws its rest matrix (skeleton_3d.cpp:551).
    const rest = restMatrix(poses, index, size, units);
    target.matrixAutoUpdate = !rest;
    publishDeclaredPose(
      target,
      glbPose((object) => {
        object.updateMatrix = THREE.Object3D.prototype.updateMatrix;
        writeJoint(joint, poses, object);
        if (!rest) return;
        object.matrix.copy(rest);
        object.matrixWorldNeedsUpdate = true;
      })
    );
  }
}
