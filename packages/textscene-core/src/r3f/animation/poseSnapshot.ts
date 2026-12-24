import type { Instance } from '@react-three/fiber';
import { Euler, type Object3D, type Quaternion, type Vector3 } from 'three';
import { applyDeclaredPose, declaredPoses } from './declaredPose';

export interface PoseSnapshot {
  object: Object3D;
  position: Vector3;
  rotation: Euler;
  quaternion: Quaternion;
  scale: Vector3;
  /** Written only by `followText`: the transform props that this pose has taken. */
  props: TransformProps | undefined;
}

type TransformProps = Readonly<Record<string, unknown>>;

/** What React set on the object last. A mixer writes over the values, and never over these props. */
function transformPropsOf(object: Object3D): TransformProps | undefined {
  return (object as Object3D & { __r3f?: Instance }).__r3f?.props;
}

/** Every object in `root`'s subtree, and `root` itself. */
export function subtreeObjects(root: Object3D): Object3D[] {
  const objects: Object3D[] = [];
  root.traverse((object) => objects.push(object));
  return objects;
}

/**
 * Snapshot each object's local transform. The Euler rotation too: it carries the order an
 * AnimationPlayer reorders its targets to, which the quaternion does not.
 */
export function snapshotPose(objects: readonly Object3D[]): PoseSnapshot[] {
  return objects.map((object) => ({
    object,
    position: object.position.clone(),
    rotation: object.rotation.clone(),
    quaternion: object.quaternion.clone(),
    scale: object.scale.clone(),
    props: transformPropsOf(object),
  }));
}

/**
 * The new value of a prop that the text changed, and null for one that it did not.
 * @perFrame
 */
function changedProp(next: unknown, last: unknown): readonly number[] | null {
  if (next === last || !Array.isArray(next)) return null;
  if (!Array.isArray(last)) return next;
  for (let i = 0; i < next.length; i++) if (next[i] !== last[i]) return next;
  return null;
}

/**
 * Takes each transform that the text changed since this pose was taken.
 * @perFrame
 */
function followText(snap: PoseSnapshot): void {
  const { props: last, position, rotation, quaternion, scale } = snap;
  const props = transformPropsOf(snap.object);
  if (!props || props === last) return;
  snap.props = props;
  const { order } = rotation;
  const moved = changedProp(props.position, last?.position);
  if (moved) position.fromArray(moved);
  const scaled = changedProp(props.scale, last?.scale);
  if (scaled) scale.fromArray(scaled);
  const turned = changedProp(props.rotation, last?.rotation);
  if (turned) {
    rotation.set(turned[0]!, turned[1]!, turned[2]!, Euler.DEFAULT_ORDER);
    quaternion.setFromEuler(rotation);
    if (order !== Euler.DEFAULT_ORDER) rotation.reorder(order);
  }
}

/** @perFrame */
export function restoreSnapshot(snapshots: readonly PoseSnapshot[]): void {
  for (let i = 0; i < snapshots.length; i++) restorePose(snapshots[i]!);
}

/** @perFrame */
export function restorePose(snap: PoseSnapshot): void {
  const { object } = snap;
  const declared = declaredPoses.get(object);
  if (declared) {
    object.rotation.order = snap.rotation.order;
    applyDeclaredPose(object, declared);
    return;
  }
  followText(snap);
  showSnapshot(snap);
}

/** @perFrame */
export function showSnapshot({ object, position, rotation, quaternion, scale }: PoseSnapshot): void {
  object.position.copy(position);
  // Quaternion first: the Euler copy then derives it again, keeping a turn past π that it wraps.
  object.quaternion.copy(quaternion);
  object.rotation.copy(rotation);
  object.scale.copy(scale);
}
