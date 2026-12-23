import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { boolSlotValue } from '../../../godot/variant/variantBool';
import type { TscnNode } from '../../../parser/types';
import { godotNodePaths, godotScene } from '../../../resources/formats/glb/godotNodes';
import { getAncestorPaths } from '../../../utils/nodePath';
import type { GlbObjectEntry } from './glbHierarchy';
import { glbOverridePath, isApplicableGlbOverride, resolveGlbOverrideTarget } from './glbNodeOverrides';
import { findGlbFrame, findGlbNode, glbFrames, type GlbFrame } from './glbPathLookup';
import type { AnimatedVisible } from './useAnimatedGlbVisibility';

/** A node of a GLB by its object, and a Skeleton3D or BoneAttachment3D by its path below the GLB root. */
export type HiddenGlbNodes = ReadonlySet<THREE.Object3D | string>;

/** What the import hides, and then what each heading that writes `visible` hides or shows. */
export function hiddenGlbNodes(
  root: THREE.Object3D,
  entries: readonly GlbObjectEntry[],
  overrides: readonly TscnNode[]
): HiddenGlbNodes {
  const hidden = new Set<THREE.Object3D | string>();
  for (const { path, properties } of godotScene(root)) {
    if (boolSlotValue(properties.visible) !== false) continue;
    const key = findGlbFrame(entries, path)?.path ?? findGlbNode(entries, path)?.object;
    if (key) hidden.add(key);
  }
  for (const override of overrides) {
    const isVisible = boolSlotValue(override.rawProperties.visible);
    if (isVisible === undefined || !isApplicableGlbOverride(override)) continue;
    const frame = findGlbFrame(entries, glbOverridePath(override));
    const key = frame?.path ?? resolveGlbOverrideTarget(root, entries, override);
    if (!key) continue;
    if (isVisible) hidden.delete(key);
    else hidden.add(key);
  }
  return hidden;
}

/** A frame of the GLB with what its `visible` governs. */
interface FrameMembers {
  frame: GlbFrame;
  /** Its group, and each object of a node below it, such as a skinned mesh the group does not hold. */
  below: THREE.Object3D[];
}

const frameMembers = perObject((entries: readonly GlbObjectEntry[]): readonly FrameMembers[] => {
  const members = glbFrames(entries).map((frame) => ({ frame, below: frame.group ? [frame.group] : [] }));
  const belowPath = new Map<string, THREE.Object3D[]>(members.map(({ frame, below }) => [frame.path, below]));
  for (const { object } of entries) {
    for (const path of godotNodePaths(object)) {
      for (const ancestor of getAncestorPaths(path)) belowPath.get(ancestor)?.push(object);
    }
  }
  return members;
});

/** Shows each object whose own value and the value of each frame above it say so. A `pushed` value wins. */
export function writeGlbVisibility(
  root: THREE.Object3D,
  entries: readonly GlbObjectEntry[],
  hidden: HiddenGlbNodes,
  pushed: AnimatedVisible
): void {
  const isShown = (key: THREE.Object3D | string) => pushed.get(key) ?? !hidden.has(key);
  const frames = frameMembers(entries);
  const hiddenByFrame = new Set<THREE.Object3D>();
  for (const { frame, below } of frames) {
    if (!isShown(frame.path)) for (const object of below) hiddenByFrame.add(object);
  }
  root.visible = isShown(root);
  for (const { object } of entries) object.visible = isShown(object) && !hiddenByFrame.has(object);
  for (const { frame } of frames) if (frame.group) frame.group.visible = !hiddenByFrame.has(frame.group);
}
