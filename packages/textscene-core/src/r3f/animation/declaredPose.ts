import { Object3D, type AnimationAction, type AnimationClip } from 'three';
import type { Transform3D } from '../../godot/math/transform3d';
import { transformChannels } from './transformChannels';
import { contributesToPose } from './contributesToPose';
import type { PosePlace } from './posePlace';

export type DeclaredPose = (target: Object3D, local?: Transform3D, basisKeyed?: boolean) => void;

interface HeldChannels {
  channels: ReturnType<typeof transformChannels>;
  values: Object3D;
  /** The place of the values in the order of `nextWrite`. */
  writtenAt: number;
  isHeldBack: MixedLocal['isHeldBack'];
}

/** What a mixer sampled for an object that a relay of its own driver can place. */
export interface MixedLocal {
  /** The parts that `values` holds, which can be fewer than a blend of several clips keys. */
  channels: ReturnType<typeof transformChannels>;
  values: Object3D;
  /** Whether that relay stands over the values. Asked again on each use, because it can end. */
  isHeldBack: () => boolean;
}

const isNeverHeldBack = () => false;

type MixedChannels = Map<Object3D, Set<string>>;
export interface AfterMix {
  /**
   * Null `place` releases the pose.
   * @perFrame
   */
  write(channels: ReadonlyMap<Object3D, ReadonlySet<string>>, place: PosePlace | null, delta?: number): void;
  /**
   * Moves what still changes over the pose that `write` gave last, `delta` seconds on.
   * @perFrame
   */
  advanceHeld(delta: number): void;
}

type UpdateMatrix = Object3D['updateMatrix'];

/** A transform outside the local of an object. Its updater calls `inner`, the updater of that local. */
export interface OuterLayer {
  /** Written only by `keepLayerOutside`, for each updater that a file pose or a keyed basis assigns. */
  inner: UpdateMatrix;
  readonly updateMatrix: UpdateMatrix;
}

interface MountedPose {
  file: DeclaredPose;
  intrinsicUpdate: Object3D['updateMatrix'];
  /** In the order of their places, which `placeOwner` keeps. */
  owners?: Map<object, HeldChannels>;
  /** The greatest place of the owners, or of one that left since. Written only by `placeOwner`. */
  lastPlace?: number;
  /** The owner at that place. Written only by `placeOwner`. */
  lastOwner?: object;
  /** The relay that presents this pose, and its place in the same order. Written only by `applyRelayPose`. */
  relay?: { local: Transform3D | undefined; writtenAt: number };
  /** Written by the relay targets of a mixer in its move, cleared by the report after it. */
  mixed?: MixedLocal;
  /** Not in the channels, which a mixer holds and compares with its next sample. */
  layer?: OuterLayer;
}

// eslint-disable-next-line no-restricted-syntax -- a mounted producer replaces its file pose independently of mixer and snapshot reads
export const declaredPoses = new WeakMap<Object3D, MountedPose>();

/** @perFrame */
function keepLayerOutside(object: Object3D, { layer }: MountedPose) {
  if (!layer || object.updateMatrix === layer.updateMatrix) return;
  layer.inner = object.updateMatrix;
  object.updateMatrix = layer.updateMatrix;
  object.updateMatrix();
}

/** Draws `object` through `layer`, over the local its file and its mixers give it, or without one. */
export function applyOuterLayer(object: Object3D, pose: MountedPose, layer: OuterLayer | undefined) {
  if (pose.layer) object.updateMatrix = pose.layer.inner;
  pose.layer = layer;
  if (layer) keepLayerOutside(object, pose);
  else object.updateMatrix();
}

/** Written only by {@link noteBasisChannels}, which {@link applyDeclaredPose} runs and reads at once. */
let hasBasisChannels = false;
/** Written only by {@link applyDeclaredPose}: the relay of the pose that it replays. */
let replayedRelay: MountedPose['relay'];

function noteBasisChannels(held: HeldChannels): void {
  hasBasisChannels ||= !isRelayed(replayedRelay, held) && !held.channels.positionOnly;
}

/** Replays one owner's channels onto the object it is called with as `this`. */
function replayOwner(this: Object3D, held: HeldChannels): void {
  if (!isRelayed(replayedRelay, held)) showHeld(held, this);
}

function showHeld({ channels, values }: HeldChannels, object: Object3D): void {
  channels.alignEuler(values, object);
  channels.copy(values, object);
}

/**
 * Replay each independent player's owned channels in the order it last moved this object.
 * @perFrame
 */
export function applyDeclaredPose(object: Object3D, pose: MountedPose, local?: Transform3D) {
  const { owners, relay } = pose;
  hasBasisChannels = false;
  replayedRelay = relay;
  owners?.forEach(noteBasisChannels);
  const basisKeyed = hasBasisChannels;
  pose.file(object, relay ? relay.local : local, basisKeyed);
  owners?.forEach(replayOwner, object);
  if (basisKeyed) object.updateMatrix = pose.intrinsicUpdate;
  keepLayerOutside(object, pose);
}

/** A relay shows over each owner from before `writtenAt`. Zero releases it, and `local` shows below them. */
export function applyRelayPose(
  object: Object3D,
  pose: MountedPose,
  local: Transform3D | undefined,
  writtenAt: number
) {
  pose.relay = writtenAt > 0 ? { local, writtenAt } : undefined;
  applyDeclaredPose(object, pose, local);
}

type Owners = NonNullable<MountedPose['owners']>;

/** Whether `held` came last. In a frame each owner does, so it reads no other one there. */
function placeOwner(pose: MountedPose, owner: object, held: HeldChannels): boolean {
  const owners = pose.owners!;
  if (held.writtenAt < (pose.lastPlace ?? 0) && placeBelow(owners, owner, held)) return false;
  pose.lastPlace = held.writtenAt;
  if (pose.lastOwner === owner) return true;
  pose.lastOwner = owner;
  owners.delete(owner);
  owners.set(owner, held);
  return true;
}

/** Places `held` below each owner that came after it. False where none did. */
function placeBelow(owners: Owners, owner: object, held: HeldChannels): boolean {
  const later = [...owners].filter(([, otherHeld]) => otherHeld.writtenAt > held.writtenAt);
  if (later.length === 0) return false;
  owners.delete(owner);
  owners.set(owner, held);
  for (const [other, otherHeld] of later) {
    owners.delete(other);
    owners.set(other, otherHeld);
  }
  return true;
}

/** A held mixer owns only its actual bound channels when the file pose changes. */
export function publishDeclaredPose(
  object: Object3D,
  file: DeclaredPose,
  intrinsicUpdate: Object3D['updateMatrix'] = Object3D.prototype.updateMatrix
) {
  const pose = declaredPoses.get(object);
  if (pose) {
    pose.file = file;
    pose.intrinsicUpdate = intrinsicUpdate;
    applyDeclaredPose(object, pose);
  } else {
    declaredPoses.set(object, { file, intrinsicUpdate });
    file(object);
  }
}

type BoundProperties = Map<Object3D, Set<string>>;
// eslint-disable-next-line no-restricted-syntax -- bindClip records the resolved objects and properties of each new clip
export const declaredTracks = new WeakMap<AnimationClip, { tracks: BoundProperties; afterMix?: AfterMix }>();

type Actions = ReadonlyMap<string, AnimationAction>;
// eslint-disable-next-line no-restricted-syntax -- release reads only handles published when a mixer first writes
const sampledMixers = new WeakMap<Actions, () => void>();

/**
 * A stop can end a contributor on a held playhead without another mixer update.
 * @perFrame
 */
export function releaseStoppedChannels(actions: Actions) {
  sampledMixers.get(actions)?.();
}

interface Writer {
  action: AnimationAction;
  parts: Set<string>;
  active: boolean;
}

/** Whether the object shows the relay over these values. */
function isRelayed(relay: MountedPose['relay'], { isHeldBack, writtenAt }: HeldChannels): boolean {
  return !!relay && (isHeldBack() || relay.writtenAt >= writtenAt);
}

/** Bind only the declared producers in this mixer. A weighted AnimationTree can share one target. */
export function declaredWrites(actions: Actions) {
  let writers: Map<Object3D, Writer[]> | undefined;
  let afterMix: AfterMix | undefined;
  for (const action of actions.values()) {
    const binding = declaredTracks.get(action.getClip());
    if (!binding) continue;
    const { tracks } = binding;
    afterMix ??= binding.afterMix;
    writers ??= new Map();
    for (const [object, parts] of tracks) {
      const source = { action, parts, active: false };
      const list = writers.get(object);
      if (list) list.push(source);
      else writers.set(object, [source]);
    }
  }
  if (!writers) return;
  const bound = writers;
  const channels: MixedChannels | undefined = afterMix && new Map();
  const owner = {};
  /** Null `place` is a release outside a write. */
  const report = (place: PosePlace | null = null, delta?: number) => {
    for (const [object, sources] of bound) {
      const pose = declaredPoses.get(object);
      const previous = pose?.owners?.get(owner);
      let changed = false;
      let isDriven = false;
      for (const source of sources) {
        const active = (place || source.active) && contributesToPose(source.action);
        if (active !== source.active) {
          source.active = active;
          changed = true;
        }
        isDriven ||= source.active;
      }
      // An object can declare its pose after the first write.
      const isNew = !!(place && pose && !previous && isDriven);
      const parts =
        changed || isNew
          ? new Set(sources.filter((source) => source.active).flatMap((source) => [...source.parts]))
          : undefined;
      if (parts && channels) {
        if (parts.size) channels.set(object, parts);
        else channels.delete(object);
      }
      if (!pose) continue;
      let held = previous;
      if (parts) {
        // A release registers nobody: only a write gives a place in the order.
        const isRegistered = !!(place || previous) && parts.size > 0;
        held = isRegistered
          ? {
              channels: transformChannels(parts),
              values: previous?.values ?? new Object3D(),
              writtenAt: previous?.writtenAt ?? 0,
              isHeldBack: previous?.isHeldBack ?? isNeverHeldBack,
            }
          : undefined;
        if (held) (pose.owners ??= new Map()).set(owner, held);
        else pose.owners?.delete(owner);
      }
      let isShown = true;
      if (place && held) {
        if (held.values.rotation.order !== object.rotation.order)
          held.values.rotation.order = object.rotation.order;
        held.channels.copy(object, held.values);
        pose.mixed?.channels.copy(pose.mixed.values, held.values);
        held.writtenAt = place.writtenAt;
        held.isHeldBack = pose.mixed?.isHeldBack ?? isNeverHeldBack;
        isShown = placeOwner(pose, owner, held) && !isRelayed(pose.relay, held);
      }
      if ((changed && previous) || !isShown) applyDeclaredPose(object, pose);
      else if (place && held && !held.channels.positionOnly)
        // A keyed basis replaces a file shear. An intrinsic updater still maps into the object's space.
        object.updateMatrix = pose.intrinsicUpdate;
      keepLayerOutside(object, pose);
      pose.mixed = undefined;
    }
    // A blended skeleton samples all its joints together, after every channel has settled.
    if (channels) afterMix!.write(channels, place, delta);
  };
  sampledMixers.set(actions, report);
  return (move: () => void, place: PosePlace, delta?: number) => {
    for (const object of bound.keys()) {
      const pose = declaredPoses.get(object);
      const held = pose?.relay && pose.owners?.get(owner);
      // THREE writes no value that did not change, also where a relay wrote over it.
      if (held) showHeld(held, object);
    }
    move();
    report(place, delta);
  };
}
