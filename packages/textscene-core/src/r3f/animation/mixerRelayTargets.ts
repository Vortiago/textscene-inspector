import { Object3D, type AnimationClip } from 'three';
import { storedTransform3D, type Transform3D } from '../../godot/math/transform3d.js';
import { storedVector3 } from '../../godot/math/real.js';
import { matrixToTransform3D } from '../nodeTreeTransforms.js';
import { applyNodeTransform, decomposeForR3F } from '../nodeTransform.js';
import { relayLocalKey, type BoneTransport } from '../../nodes/3d/skeleton3d/poseSample.js';
import type { RelayLocal } from '../../nodes/shared/remotetransform/remoteTransforms.js';
import type { HoldsBack } from './clipPlayback/movedTargets.js';
import { declaredPoses, declaredTracks, type MixedLocal } from './declaredPose.js';
import { transformChannels } from './transformChannels.js';
import { drawnLocalOf, nodeLocalOf, glbRowOf } from '../internal/glb-scene-root/glbNodeUnits.js';
import type { PushedWriter } from './pushedWriter.js';
import { splitTrackName } from './trackTargets.js';

/** Keeps the mixer and drawn locals of targets shared by a carried relay of `writer` and the clip. */
export function mixerRelayTargets(writer: Pick<PushedWriter<BoneTransport>, 'valueAt'>) {
  let scratch: Object3D | undefined;
  type Target = {
    object: Object3D;
    channels: ReturnType<typeof transformChannels>;
    clean: Object3D;
    mixed: MixedLocal;
    /** Whether `declaredWrites` reads `mixed` for the clip, and clears it. */
    isDeclared: boolean;
    shown?: Object3D;
    sampled: boolean;
    relayKey: string;
    release: NonNullable<RelayLocal['release']>;
  };
  let clip: AnimationClip | undefined;
  let paths: ReadonlySet<string> | null = null;
  let selected = new Map<string, Target>();
  /** Written only as `move` selects its targets. It outlives `clear`, because the last sample does too. */
  let relayKeys = new Map<Object3D, string>();
  const read = (target: Target | undefined, base: Transform3D, spatial?: boolean) => {
    if (!target?.sampled) return;
    const row = glbRowOf(target.object);
    if (!row) return readDrawn(target, base, spatial);
    return nodeLocalOf(row, readDrawn(target, drawnLocalOf(row, base), spatial));
  };
  const readDrawn = (target: Target, local: Transform3D, spatial = false): Transform3D => {
    scratch ??= new Object3D();
    if (target.channels.positionOnly) {
      scratch.position.copy(local.origin);
      target.channels.copy(target.clean, scratch);
      return { ...local, origin: storedVector3(scratch.position) };
    }
    scratch.rotation.order = 'XYZ';
    // An ordinary carried spatial input has no relay writer. Keep its declared signed channels.
    const declared = declaredPoses.get(target.object);
    if (declared) declared.file(scratch, spatial ? undefined : local, true);
    else applyNodeTransform(scratch, decomposeForR3F(local));
    scratch.rotation.reorder(target.object.rotation.order);
    target.channels.copy(target.clean, scratch);
    scratch.updateMatrix();
    return storedTransform3D(matrixToTransform3D(scratch.matrix));
  };

  /** A correction moves the group around the target, and leaves the target to its mixer. */
  const isRelayed = (relayKey: string) => {
    const value = writer.valueAt(relayKey);
    return value !== undefined && 'correction' in value && !value.correction;
  };

  const isHeldBackBelowRelay: HoldsBack = (object) => {
    const relayKey = relayKeys.get(object);
    return relayKey !== undefined && isRelayed(relayKey);
  };

  const createTarget = (path: string, object: Object3D, parts: Set<string>, isDeclared: boolean): Target => {
    const clean = new Object3D();
    const relayKey = relayLocalKey(path);
    const channels = transformChannels(parts);
    const target: Target = {
      object,
      channels,
      clean,
      mixed: { channels, values: clean, isHeldBack: () => isRelayed(relayKey) },
      isDeclared,
      sampled: false,
      relayKey,
      release: (base) => (selected.get(path) === target ? read(target, base) : undefined),
    };
    return target;
  };

  return {
    read: (path: string, base: Transform3D, spatial?: boolean) => read(selected.get(path), base, spatial),
    releaseOf: (path: string) => selected.get(path)?.release,
    clear() {
      for (const target of selected.values()) target.sampled = false;
      selected.clear();
      clip = undefined;
      paths = null;
    },
    move(
      next: AnimationClip,
      wanted: ReadonlySet<string> | null,
      objects: ReadonlyMap<string, Object3D>,
      move: (isHeldBack?: HoldsBack) => void
    ) {
      if (!wanted && !selected.size) return move();
      if (next !== clip || wanted !== paths) {
        const byObject = new Map<string, Set<string>>();
        for (const track of next.tracks) {
          const { path, property } = splitTrackName(track.name);
          let parts = byObject.get(path);
          if (!parts) byObject.set(path, (parts = new Set()));
          parts.add(property);
        }
        const declared = declaredTracks.get(next)?.tracks;
        const previous = selected;
        selected = new Map();
        for (const path of wanted ?? []) {
          const object = objects.get(path);
          const parts = object && byObject.get(object.uuid);
          if (!object || !parts) continue;
          const last = previous.get(path);
          selected.set(
            path,
            next === clip && last?.object === object
              ? last
              : createTarget(path, object, parts, !!declared?.has(object))
          );
        }
        // A same-clip release follows this mixer update. Keep sampling its keyed parts through that release.
        if (clip === next)
          for (const [path, last] of previous)
            if (!selected.has(path) && objects.get(path) === last.object) selected.set(path, last);
        relayKeys = new Map(Array.from(selected.values(), ({ object, relayKey }) => [object, relayKey]));
        clip = next;
        paths = wanted;
      }
      // THREE skips unchanged setters. Restore its keyed parts before each move, then save the new input.
      for (const [path, target] of selected) {
        const { object, clean, channels } = target;
        const isHeldBack = isRelayed(target.relayKey);
        clean.rotation.order = object.rotation.order;
        if (target.sampled) {
          if (isHeldBack) {
            target.shown ??= new Object3D();
            target.shown.rotation.order = object.rotation.order;
            channels.copy(object, target.shown);
          }
          channels.copy(clean, object);
        }
        if (!isHeldBack && !paths?.has(path)) selected.delete(path);
      }
      move(isHeldBackBelowRelay);
      for (const target of selected.values()) {
        target.channels.copy(target.object, target.clean);
        const declared = target.isDeclared && declaredPoses.get(target.object);
        if (declared) declared.mixed = target.mixed;
        if (target.sampled && isRelayed(target.relayKey)) target.channels.copy(target.shown!, target.object);
        target.sampled = true;
      }
    },
  };
}
