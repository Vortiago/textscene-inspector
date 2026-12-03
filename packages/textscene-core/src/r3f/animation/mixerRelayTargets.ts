import { Object3D, type AnimationAction } from 'three';
import { storedTransform3D, type Transform3D } from '../../godot/math/transform3d.js';
import { storedVector3 } from '../../godot/math/real.js';
import { matrixToTransform3D } from '../nodeTreeTransforms.js';
import { applyNodeTransform, decomposeForR3F } from '../nodeTransform.js';
import { declaredPoses } from './poseSnapshot.js';
import { splitTrackName } from './trackTargets.js';

/** Copies the selected action's actual output, including blended tracks sharing a binding. */
function channels(properties: Set<string>) {
  const copy: ((from: Object3D, to: Object3D) => void)[] = [];
  for (const property of ['position', 'scale', 'rotation'] as const) {
    if (property === 'rotation' && properties.has('.quaternion')) {
      copy.push((from, to) => to.quaternion.copy(from.quaternion));
    } else if (property !== 'rotation' && properties.has('.' + property)) {
      copy.push((from, to) => to[property].copy(from[property]));
    } else {
      for (const axis of ['x', 'y', 'z'] as const) {
        if (properties.has('.' + property + '[' + axis + ']'))
          copy.push((from, to) => {
            to[property][axis] = from[property][axis];
          });
      }
    }
  }
  return {
    positionOnly: [...properties].every((property) => property.startsWith('.position')),
    copy(from: Object3D, to: Object3D) {
      for (const part of copy) part(from, to);
    },
  };
}

/** Keeps the mixer and drawn locals of targets shared by a carried relay and the selected clip. */
export function mixerRelayTargets() {
  let scratch: Object3D | undefined;
  type Target = {
    object: Object3D;
    channels: ReturnType<typeof channels>;
    clean: Object3D;
    shown?: Object3D;
    sampled: boolean;
    presented: boolean;
  };
  let action: AnimationAction | undefined;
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
    const declared = spatial && declaredPoses.get(target.object);
    if (declared) declared(scratch);
    else applyNodeTransform(scratch, decomposeForR3F(local));
    scratch.rotation.reorder(target.object.rotation.order);
    target.channels.copy(target.clean, scratch);
    scratch.updateMatrix();
    return storedTransform3D(matrixToTransform3D(scratch.matrix));
  };

  return {
    read: (path: string, base: Transform3D, spatial?: boolean) => read(selected.get(path), base, spatial),
    present(path: string) {
      const target = selected.get(path);
      if (!target) return;
      target.shown ??= new Object3D();
      target.presented = true;
      return (base: Transform3D) => {
        target.presented = false;
        if (selected.get(path) !== target) return;
        const local = read(target, base);
        if (!paths?.has(path)) selected.delete(path);
        return local;
      };
    },
    clear() {
      for (const target of selected.values()) target.sampled = false;
      selected.clear();
      action = undefined;
      paths = null;
    },
    move(
      next: AnimationAction,
      wanted: ReadonlySet<string> | null,
      objects: ReadonlyMap<string, Object3D>,
      move: () => void
    ) {
      if (!wanted && !selected.size) return move();
      if (next !== action || wanted !== paths) {
        const byObject = new Map<string, Set<string>>();
        for (const track of next.getClip().tracks) {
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
            next === action && last?.object === object
              ? last
              : {
                  object,
                  channels: channels(parts),
                  clean: new Object3D(),
                  sampled: false,
                  presented: false,
                }
          );
        }
        // A same-clip release follows this mixer update. Keep sampling its keyed parts through that release.
        if (action === next)
          for (const [path, last] of previous)
            if (last.presented && !selected.has(path) && objects.get(path) === last.object)
              selected.set(path, last);
        action = next;
        paths = wanted;
      }
      // THREE skips unchanged setters. Restore its keyed parts before each move, then save the new input.
      for (const { object, clean, shown, channels, sampled, presented } of selected.values()) {
        clean.rotation.order = object.rotation.order;
        if (sampled) {
          if (shown && presented) {
            shown.rotation.order = object.rotation.order;
            channels.copy(object, shown);
          }
          channels.copy(clean, object);
        }
      }
      move();
      for (const target of selected.values()) {
        target.channels.copy(target.object, target.clean);
        if (target.sampled && target.presented) target.channels.copy(target.shown!, target.object);
        target.sampled = true;
      }
    },
  };
}
