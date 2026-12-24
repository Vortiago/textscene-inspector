import { Object3D, type AnimationClip } from 'three';
import { storedTransform3D, type Transform3D } from '../../godot/math/transform3d.js';
import { storedVector3 } from '../../godot/math/real.js';
import { matrixToTransform3D } from '../nodeTreeTransforms.js';
import { applyNodeTransform, decomposeForR3F } from '../nodeTransform.js';
import type { RelayedTrack } from '../../nodes/shared/remotetransform/remoteTransforms.js';
import { declaredPoses } from './declaredPose.js';
import { transformChannels } from './transformChannels.js';
import { splitTrackName } from './trackTargets.js';

/** Keeps the mixer and drawn locals of targets shared by a carried relay and the selected clip. */
export function mixerRelayTargets() {
  let scratch: Object3D | undefined;
  type Target = {
    object: Object3D;
    channels: ReturnType<typeof transformChannels>;
    clean: Object3D;
    shown?: Object3D;
    sampled: boolean;
    isShown: boolean;
    track: RelayedTrack;
  };
  let clip: AnimationClip | undefined;
  let paths: ReadonlySet<string> | null = null;
  let selected = new Map<string, Target>();
  const read = (target: Target | undefined, local: Transform3D, spatial = false) => {
    if (!target?.sampled) return;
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

  const createTarget = (path: string, object: Object3D, parts: Set<string>): Target => {
    const target: Target = {
      object,
      channels: transformChannels(parts),
      clean: new Object3D(),
      sampled: false,
      isShown: false,
      track: {
        show() {
          target.shown ??= new Object3D();
          target.isShown = true;
        },
        release(base) {
          target.isShown = false;
          if (selected.get(path) !== target) return;
          const local = read(target, base);
          if (!paths?.has(path)) selected.delete(path);
          return local;
        },
      },
    };
    return target;
  };

  return {
    read: (path: string, base: Transform3D, spatial?: boolean) => read(selected.get(path), base, spatial),
    trackAt: (path: string) => selected.get(path)?.track,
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
      move: () => void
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
        const previous = selected;
        selected = new Map();
        for (const path of wanted ?? []) {
          const object = objects.get(path);
          const parts = object && byObject.get(object.uuid);
          if (!object || !parts) continue;
          const last = previous.get(path);
          selected.set(
            path,
            next === clip && last?.object === object ? last : createTarget(path, object, parts)
          );
        }
        // A same-clip release follows this mixer update. Keep sampling its keyed parts through that release.
        if (clip === next)
          for (const [path, last] of previous)
            if (last.isShown && !selected.has(path) && objects.get(path) === last.object)
              selected.set(path, last);
        clip = next;
        paths = wanted;
      }
      // THREE skips unchanged setters. Restore its keyed parts before each move, then save the new input.
      for (const { object, clean, shown, channels, sampled, isShown } of selected.values()) {
        clean.rotation.order = object.rotation.order;
        if (sampled) {
          if (shown && isShown) {
            shown.rotation.order = object.rotation.order;
            channels.copy(object, shown);
          }
          channels.copy(clean, object);
        }
      }
      move();
      for (const target of selected.values()) {
        target.channels.copy(target.object, target.clean);
        if (target.sampled && target.isShown) {
          const declared = declaredPoses.get(target.object);
          if (declared) declared.mixer = target.clean;
          target.channels.copy(target.shown!, target.object);
        }
        target.sampled = true;
      }
    },
  };
}
