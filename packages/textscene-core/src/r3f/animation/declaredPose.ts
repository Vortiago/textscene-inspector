import { Object3D, type AnimationAction, type AnimationClip } from 'three';
import type { Transform3D } from '../../godot/math/transform3d';
import { transformChannels } from './transformChannels';

export type DeclaredPose = (target: Object3D, local?: Transform3D, basisKeyed?: boolean) => void;

interface HeldChannels {
  channels: ReturnType<typeof transformChannels>;
  values: Object3D;
}

interface MountedPose {
  file: DeclaredPose;
  held?: HeldChannels;
  presented?: boolean;
  mixer?: Object3D;
}

// eslint-disable-next-line no-restricted-syntax -- a mounted producer replaces its file pose independently of mixer and snapshot reads
export const declaredPoses = new WeakMap<Object3D, MountedPose>();

function applyFile(object: Object3D, pose: MountedPose) {
  if (pose.presented) return;
  const held = pose.held;
  pose.file(object, undefined, held && !held.channels.positionOnly);
  held?.channels.copy(held.values, object);
}

/** A held mixer owns only its actual bound channels when the file pose changes. */
export function publishDeclaredPose(object: Object3D, file: DeclaredPose) {
  const pose = declaredPoses.get(object);
  if (pose) {
    pose.file = file;
    applyFile(object, pose);
  } else {
    declaredPoses.set(object, { file });
    file(object);
  }
}

type BoundProperties = Map<Object3D, Set<string>>;
// eslint-disable-next-line no-restricted-syntax -- bindClip records the resolved objects and properties of each new clip
export const declaredTracks = new WeakMap<AnimationClip, BoundProperties>();

interface Writer {
  action: AnimationAction;
  parts: Set<string>;
  active: boolean;
}

/** Bind only the declared producers in this mixer. A weighted AnimationTree can share one target. */
export function declaredWrites(actions: ReadonlyMap<string, AnimationAction>) {
  let writers: Map<Object3D, Writer[]> | undefined;
  for (const action of actions.values()) {
    const tracks = declaredTracks.get(action.getClip());
    if (!tracks) continue;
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
  return () => {
    for (const [object, sources] of bound) {
      const pose = declaredPoses.get(object)!;
      let changed = false;
      for (const source of sources) {
        const { action } = source;
        const active = action.isScheduled() && action.enabled && action.getEffectiveWeight() > 0;
        if (active !== source.active) {
          source.active = active;
          changed = true;
        }
      }
      const previous = pose.held;
      if (changed) {
        const parts = new Set(
          sources.filter((source) => source.active).flatMap((source) => [...source.parts])
        );
        pose.held = parts.size
          ? { channels: transformChannels(parts), values: previous?.values ?? new Object3D() }
          : undefined;
      }
      const held = pose.held;
      if (held) {
        if (held.values.rotation.order !== object.rotation.order)
          held.values.rotation.order = object.rotation.order;
        held.channels.copy(pose.mixer ?? object, held.values);
      }
      pose.mixer = undefined;
      if (changed && previous) applyFile(object, pose);
      else if (held && !held.channels.positionOnly && !pose.presented)
        object.updateMatrix = Object3D.prototype.updateMatrix;
    }
  };
}
