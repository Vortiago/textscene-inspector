/**
 * Exact binding for an animation's transform tracks. A clip template names each track by its
 * target's scene path (`Root/Right/Arm.position`). Binding renames it to that object's `uuid`, which
 * `PropertyBinding.findNode` matches anywhere below the mixer root. Two same-named nodes never
 * collide, and a path through a missing node binds nothing, as Godot's `get_node` does.
 */

import { AnimationClip, type KeyframeTrack, type Object3D } from 'three';
import { declaredTracks, declaredPoses, type AfterMix } from './declaredPose';
import { warn } from '@textscene/utils/logger';
import { godotNodeName } from '../../resources/formats/glb/godotNodes';
import { scaleValues } from '../../resources/formats/glb/rootScale';
import { glbRegistryOf } from '../internal/glb-scene-root/glbRegistry';
import { declareRestingPose } from '../internal/glb-scene-root/glbNodeTransform';
import { drawnFactorsOf, glbRowOf } from '../internal/glb-scene-root/glbNodeUnits';

/** A node name never holds a `.` (`godot/string/nodeName.ts`), so the first one ends the path. */
export function splitTrackName(name: string): { path: string; property: string } {
  const dot = name.indexOf('.');
  return { path: name.slice(0, dot), property: name.slice(dot) };
}

/** Every scene path the clips' tracks name, once each, in first-seen order. */
export function trackTargetPaths(
  clips: readonly AnimationClip[],
  accepts?: (property: string) => boolean
): string[] {
  const paths = new Set<string>();
  for (const clip of clips)
    for (const track of clip.tracks) {
      const { path, property } = splitTrackName(track.name);
      if (!accepts || accepts(property)) paths.add(path);
    }
  return [...paths];
}

/**
 * The nearest object named `name` below `object`, breadth first. A glTF object answers to the name
 * Godot's importer gives it. It never enters a registered wrapper: that is another node, which
 * answers to its own path.
 */
function namedBelow(object: Object3D, name: string, wrappers: ReadonlySet<Object3D>): Object3D | null {
  // Indexed, not `shift`: shifting re-copies the queue on every visit.
  const queue = [...object.children];
  for (let i = 0; i < queue.length; i++) {
    const next = queue[i]!;
    if (wrappers.has(next)) continue;
    if ((godotNodeName(next) ?? next.name) === name) return next;
    queue.push(...next.children);
  }
  return null;
}

/** The object reached from `object` by the nearest object of each name in turn, or null where one is missing. */
function namedPathBelow(
  object: Object3D,
  names: readonly string[],
  wrappers: ReadonlySet<Object3D>
): Object3D | null {
  let target: Object3D | null = object;
  for (const name of names) {
    target &&= namedBelow(target, name, wrappers);
  }
  return target;
}

/** @notPerFrame A caller makes a finder only when its cache misses. */
export function trackTargetFinder(
  nodeObjects: ReadonlyMap<string, Object3D>,
  registry = glbRegistryOf(nodeObjects)
): (path: string) => Object3D | null {
  const wrappers = new Set(nodeObjects.values());
  return (path) => {
    const target = registry.transformTarget(path, nodeObjects);
    if (target !== undefined) return target;
    const segments = path.split('/');
    for (let depth = segments.length; depth > 0; depth--) {
      const prefix = segments.slice(0, depth).join('/');
      const wrapper = nodeObjects.get(prefix);
      if (wrapper) return namedPathBelow(wrapper, segments.slice(depth - 1), wrappers);
    }
    return null;
  };
}

/**
 * The clip with each track renamed to its target's uuid. A track whose path has no target is
 * dropped with a warning, so the rest of the clip still plays.
 */
export function bindClip(clip: AnimationClip, targets: ReadonlyMap<string, Object3D>): AnimationClip {
  for (const target of targets.values()) if (glbRowOf(target)) declareRestingPose(target);
  const bound = bindTargets(clip, (path) => targets.get(path));
  for (const target of targets.values()) rescaleTracks(bound, target);
  return bound;
}

/** Puts the keys a scene wrote for a GLB node in the units the importer's root scale leaves its object in. */
function rescaleTracks(bound: AnimationClip, target: Object3D): void {
  const row = glbRowOf(target);
  if (!row) return;
  const factors = drawnFactorsOf(row);
  if (factors.position === 1 && factors.scale === 1) return;
  for (const track of bound.tracks) {
    const { path, property } = splitTrackName(track.name);
    if (path !== target.uuid) continue;
    if (property.startsWith('.position')) scaleValues(track, factors.position);
    else if (property.startsWith('.scale')) scaleValues(track, factors.scale);
  }
}

export type ImportedTransformTarget = Object3D | 'skip';

export function isJointProperty(property: string) {
  return property === '.position' || property === '.quaternion' || property === '.scale';
}

/** Morph tracks keep their mesh bindings when transform tracks target a separate bone. */
export function bindJointTracks(
  clip: AnimationClip,
  joints: ReadonlyMap<string, ImportedTransformTarget>,
  afterMix?: AfterMix
): AnimationClip {
  return bindTargets(
    clip,
    (path, property) => {
      if (!isJointProperty(property)) return null;
      return joints.get(path) ?? null;
    },
    afterMix
  );
}

function bindTargets(
  clip: AnimationClip,
  targetOf: (path: string, property: string) => ImportedTransformTarget | null | undefined,
  afterMix?: AfterMix
): AnimationClip {
  let declared: Map<Object3D, Set<string>> | undefined;
  const tracks = clip.tracks.flatMap((track): KeyframeTrack[] => {
    const { path, property } = splitTrackName(track.name);
    const target = targetOf(path, property);
    if (target === 'skip') return [];
    if (target === null) return [track];
    if (!target) {
      warn(`[AnimationPlayer] "${clip.name}": no node at "${path}", so its ${property} track binds nothing`);
      return [];
    }
    if (afterMix || declaredPoses.has(target)) {
      declared ??= new Map();
      const parts = declared.get(target);
      if (parts) parts.add(property);
      else declared.set(target, new Set([property]));
    }
    const renamed = track.clone();
    renamed.name = `${target.uuid}${property}`;
    return [renamed];
  });
  const result = new AnimationClip(clip.name, clip.duration, tracks, clip.blendMode);
  result.userData = { ...clip.userData };
  if (declared) declaredTracks.set(result, { tracks: declared, afterMix });
  return result;
}
