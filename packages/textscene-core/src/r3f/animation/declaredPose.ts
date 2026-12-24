import { Object3D, Quaternion, Vector3, type AnimationAction, type AnimationClip } from 'three';
import type { Transform3D } from '../../godot/math/transform3d';
import { transformChannels } from './transformChannels';
import { contributesToPose } from './contributesToPose';

export type DeclaredPose = (target: Object3D, local?: Transform3D, basisKeyed?: boolean) => void;

interface HeldChannels {
  channels: ReturnType<typeof transformChannels>;
  values: Object3D;
  sample?: { drawn: LocalSample; before: LocalSample };
}

class LocalSample {
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly scale = new Vector3();

  take(object: Object3D) {
    this.position.copy(object.position);
    this.rotation.copy(object.quaternion);
    this.scale.copy(object.scale);
  }

  matchesPosition(object: Object3D) {
    return this.position.equals(object.position);
  }

  matchesBasis(object: Object3D) {
    return this.rotation.equals(object.quaternion) && this.scale.equals(object.scale);
  }

  restorePosition(object: Object3D) {
    object.position.copy(this.position);
  }

  restoreBasis(object: Object3D) {
    object.quaternion.copy(this.rotation);
    object.scale.copy(this.scale);
  }
}

type PresentedTargets = Map<Object3D, HeldChannels>;

function trackPresented(targets: PresentedTargets, object: Object3D, held?: HeldChannels) {
  if (held) targets.set(object, held);
  else targets.delete(object);
}

type MixedChannels = Map<Object3D, Set<string>>;
export interface AfterMix {
  /** @perFrame */
  write(channels: ReadonlyMap<Object3D, ReadonlySet<string>>, delta?: number): void;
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
  owners?: Map<PresentedTargets, HeldChannels>;
  presented?: boolean;
  mixer?: Object3D;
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

function noteBasisChannels(held: HeldChannels): void {
  hasBasisChannels ||= !held.channels.positionOnly;
}

/** Replays one owner's channels onto the object it is called with as `this`. */
function replayOwner(this: Object3D, held: HeldChannels): void {
  held.channels.alignEuler(held.values, this);
  held.channels.copy(held.values, this);
}

/**
 * Replay each independent player's owned channels in the order it last moved this object.
 * @perFrame
 */
export function applyDeclaredPose(object: Object3D, pose: MountedPose, local?: Transform3D) {
  if (pose.presented) return;
  const owners = pose.owners;
  hasBasisChannels = false;
  owners?.forEach(noteBasisChannels);
  const basisKeyed = hasBasisChannels;
  pose.file(object, local, basisKeyed);
  owners?.forEach(replayOwner, object);
  if (basisKeyed) object.updateMatrix = pose.intrinsicUpdate;
  keepLayerOutside(object, pose);
}

/** A new relay write takes precedence. A release restores the other players' contributions. */
export function applyRelayPose(
  object: Object3D,
  pose: MountedPose,
  local: Transform3D | undefined,
  presented: boolean
) {
  if (presented !== !!pose.presented) {
    pose.presented = presented;
    if (pose.owners)
      for (const [targets, held] of pose.owners)
        trackPresented(targets, object, presented ? held : undefined);
  }
  if (!presented) return applyDeclaredPose(object, pose, local);
  pose.file(object, local);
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
const sampledMixers = new WeakMap<Actions, (wrote?: boolean) => void>();

/**
 * A stop can end a contributor on a held playhead without another mixer update.
 * @perFrame
 */
export function releaseStoppedChannels(actions: Actions) {
  sampledMixers.get(actions)?.(false);
}

interface Writer {
  action: AnimationAction;
  parts: Set<string>;
  active: boolean;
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
  const presented: PresentedTargets = new Map();
  const report = (wrote = true, delta?: number) => {
    for (const [object, sources] of bound) {
      const pose = declaredPoses.get(object);
      let changed = false;
      for (const source of sources) {
        const active = (wrote || source.active) && contributesToPose(source.action);
        if (active !== source.active) {
          source.active = active;
          changed = true;
        }
      }
      const parts = changed
        ? new Set(sources.filter((source) => source.active).flatMap((source) => [...source.parts]))
        : undefined;
      if (parts && channels) {
        if (parts.size) channels.set(object, parts);
        else channels.delete(object);
      }
      if (!pose) continue;
      const sample = wrote ? presented.get(object)?.sample : undefined;
      const isDrawnBasisKept = !!pose.mixer || (!!sample && !changed && sample.before.matchesBasis(object));
      const isDrawnPositionKept =
        !!pose.mixer || (!!sample && !changed && sample.before.matchesPosition(object));
      const previous = pose.owners?.get(presented);
      let held = previous;
      if (parts) {
        held = parts.size
          ? { channels: transformChannels(parts), values: previous?.values ?? new Object3D() }
          : undefined;
        if (held) (pose.owners ??= new Map()).set(presented, held);
        else pose.owners?.delete(presented);
        if (pose.presented) trackPresented(presented, object, held);
      }
      if (wrote && held) {
        if (held.values.rotation.order !== object.rotation.order)
          held.values.rotation.order = object.rotation.order;
        held.channels.copy(pose.mixer ?? object, held.values);
        if (pose.owners!.size > 1) {
          pose.owners!.delete(presented);
          pose.owners!.set(presented, held);
        }
      }
      if (sample && isDrawnBasisKept && !previous?.channels.positionOnly) sample.drawn.restoreBasis(object);
      if (sample && isDrawnPositionKept) sample.drawn.restorePosition(object);
      if (changed && previous && !pose.presented) applyDeclaredPose(object, pose);
      else if (wrote && held && !held.channels.positionOnly && (!pose.presented || !isDrawnBasisKept))
        // A keyed basis replaces a file shear. An intrinsic updater still maps into the object's space.
        object.updateMatrix = pose.intrinsicUpdate;
      keepLayerOutside(object, pose);
      pose.mixer = undefined;
    }
    // A blended skeleton samples all its joints together, after every channel has settled.
    if (channels) afterMix!.write(channels, delta);
  };
  sampledMixers.set(actions, report);
  return (move: () => void, delta?: number) => {
    if (presented.size)
      for (const [object, held] of presented) {
        const sample = (held.sample ??= { drawn: new LocalSample(), before: new LocalSample() });
        sample.drawn.take(object);
        // THREE compares this mixer's successive samples even if another producer has since drawn the object.
        replayOwner.call(object, held);
        sample.before.take(object);
      }
    move();
    report(true, delta);
  };
}
