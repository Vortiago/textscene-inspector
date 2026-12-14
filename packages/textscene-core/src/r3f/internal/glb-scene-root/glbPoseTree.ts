import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { parseBoneAttachment3D } from '../../../nodes/3d/skeleton/boneattachment3d/parser';
import type { BoneAttachment3DProperties } from '../../../nodes/3d/skeleton/boneattachment3d/types';
import { parseSkeleton3D } from '../../../nodes/3d/skeleton3d/parser';
import type { Skeleton3DProperties } from '../../../nodes/3d/skeleton3d/types';
import { BonePoses } from '../../../nodes/3d/skeleton3d/skeletonPose';
import {
  headingLine,
  headingFile,
  keepHeadingLine,
  overlayPropertyWrites,
} from '../../../parser/overridePropertyWrites';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { bakedLocal } from './glbNodeTransform';
import {
  bakedBoneScale,
  godotBoneRest,
  isUnderGodotSkeleton,
  godotJoint,
  importedBoneTables,
  importedRigScene,
} from '../../../resources/formats/glb/godotNodes';
import type { LiveNode } from '../../../resources/liveNode';
import { insertAtIndex } from '../../../godot/scene/siblingIndex';
import { parentPathOf, joinPath, pathUnder } from '../../../utils/nodePath';
import { LiveTree, type LiveLink, type LiveStep } from '../../liveSceneTree';
import { matrixToTransform3D } from '../../nodeTreeTransforms';
import { flattenGlbObjects } from './glbHierarchy';
import { indexGlbPaths } from './glbPathLookup';
import { glbOverridePath, liftOverrideChildren, splitAttachedChildren } from './glbNodeOverrides';

function local(object: THREE.Object3D) {
  return matrixToTransform3D(new THREE.Matrix4().compose(object.position, object.quaternion, object.scale));
}

export function glbPoseNodes(
  root: THREE.Object3D,
  children: readonly LiveNode[],
  birth?: Record<string, string>
) {
  const tables = importedBoneTables(root)!;
  const entries = flattenGlbObjects(root);
  const sceneScale = 1 / bakedBoneScale(root);
  const contentLocal = (object: THREE.Object3D, path: string) => {
    // The joint already carries the rest transform of its promoted content.
    if (godotBoneRest(object) || isUnderGodotSkeleton(object)) return identityTransform3D();
    return bakedLocal(local(object), !parentPathOf(path), sceneScale);
  };
  const { frames, nodes } = indexGlbPaths(entries);
  const imported = new Map<string, LiveNode>();
  const poses = new Map<string, BonePoses>();
  const roots: LiveNode[] = [];
  const ensure = (path: string): LiveNode => {
    const existing = imported.get(path);
    if (existing) return existing;
    const name = path.slice(path.lastIndexOf('/') + 1);
    const object = nodes.get(path)?.object;
    const node: LiveNode = {
      name,
      type: 'Node3D',
      children: [],
      rawProperties: {},
      properties: { name, transform: object && contentLocal(object, path) },
    };
    // Importer nodes already exist when the instance heading finishes loading.
    if (birth) keepHeadingLine(birth, node.rawProperties);
    imported.set(path, node);
    const parent = parentPathOf(path);
    (parent ? ensure(parent).children : roots).push(node);
    return node;
  };
  // An external skeleton path can traverse AnimationPlayer even though it has no Three object.
  for (const { path, kind } of importedRigScene(root)!) {
    const node = ensure(path);
    if (kind === 'animationPlayer') node.type = 'AnimationPlayer';
  }
  for (const [path, bones] of tables) {
    const node = ensure(path);
    node.type = 'Skeleton3D';
    node.properties = {
      name: node.name,
      bones: [...bones],
      showRestOnly: false,
      motionScale: 1,
    } satisfies Skeleton3DProperties;
    poses.set(path, new BonePoses(bones, false));
  }
  for (const [path, frame] of frames) {
    if (frame.kind !== 'boneAttachment') continue;
    const joint = godotJoint(frame.entry.object);
    if (!joint) continue;
    const rig = poses.get(joint.skeleton)!;
    const node = ensure(path);
    node.type = 'BoneAttachment3D';
    node.properties = {
      name: node.name,
      transform: rig.globalPose(joint.index),
      boneIdx: joint.index,
      boneName: tables.get(joint.skeleton)![joint.index]!.name,
      overridePose: false,
      useExternalSkeleton: false,
    } satisfies BoneAttachment3DProperties;
  }
  const { attached, rest } = splitAttachedChildren(root, children);
  for (const child of attached) insertAtIndex(ensure(child.instanceSubPath!).children, child);
  for (const child of rest) insertAtIndex(roots, child);
  for (const child of liftOverrideChildren(children)) {
    if (!child.overridesExistingNode) continue;
    const path = glbOverridePath(child);
    const node = imported.get(path);
    if (!node) continue;
    const heading = { type: 'node', attributes: { name: node.name } };
    const written = child.rawProperties;
    const layer = { written, file: headingFile(written), line: headingLine(written) };
    const merged = overlayPropertyWrites(node.rawProperties, written);
    const held = node.properties;

    if (node.type === 'Skeleton3D') {
      node.properties = parseSkeleton3D(heading, merged, { ...layer, held: held as Skeleton3DProperties });
    } else if (node.type === 'BoneAttachment3D') {
      node.properties = parseBoneAttachment3D(heading, merged, {
        ...layer,
        held: held as BoneAttachment3DProperties,
      });
    }
    node.properties.transform = child.properties.transform ?? node.properties.transform ?? held.transform;
    node.rawProperties = merged;
  }
  return roots;
}

// A display path can skip both frames. Only the pose pass needs the importer's hierarchy.
const projectFrames = perObject((step: LiveStep): LiveStep => {
  const glb = step.groups.find((group) => group.glb)?.glb;
  if (!glb || !importedBoneTables(glb)) return step;
  const children = glbPoseNodes(glb, step.node.children, step.node.rawProperties);
  const node = {
    ...step.node,
    type: 'Node3D',
    properties: { ...step.node.properties, transform: step.node.properties.transform ?? local(glb) },
    children,
  };
  return { ...step, node, groups: [{ origin: 'inline', glb, scope: step.scope, children }] };
});

const projected = perObject((tree: LiveTree) => new LiveTree(tree.roots, tree.ctx, projectFrames));
export function poseTree(tree: LiveTree) {
  return tree.ctx.glbCache && tree.projectStep !== projectFrames ? projected(tree) : tree;
}

// Translate the instance root too, since this GLB may itself hang from an imported frame.
const displayPaths = perObject((tree: LiveTree) => {
  const pathOf = perObject((link: LiveLink): string => {
    const { raw, path } = link;
    const parent = parentPathOf(path);
    if (!parent) return path;
    if (
      raw.glbTargetRelPath !== undefined &&
      raw.instanceSubPath &&
      parent.endsWith('/' + raw.instanceSubPath)
    ) {
      const root = parent.slice(0, -raw.instanceSubPath.length - 1);
      return joinPath(pathUnder(pathOf(tree.at(root)!), raw.glbTargetRelPath), raw.name);
    }
    const base = pathOf(tree.at(parent)!);
    return base === parent ? path : joinPath(base, raw.name);
  });
  return pathOf;
});

export function displayPath(tree: LiveTree, path: string) {
  const link = tree.projectStep === projectFrames && tree.at(path);
  return link ? displayPaths(tree)(link) : path;
}

const identityPath = (path: string) => path;
const unchanged = {
  toDisplay: identityPath,
  toFrame: identityPath,
  toFrames: (paths: readonly string[]) => paths,
};

// Build the reverse index only for clips. A live pass can ask for a single display path.
const indexedPaths = perObject((tree: LiveTree) => {
  const display = new Map<string, string>();
  const imported = new Map<string, string>();
  tree.fold<void, void>(undefined, ({ path }, _, descend) => {
    const visible = displayPath(tree, path);
    if (visible !== path) {
      display.set(path, visible);
      imported.set(visible, path);
    }
    descend();
  });
  if (!display.size) return unchanged;
  const toFrame = (path: string) => imported.get(path) ?? path;
  return {
    toDisplay: (path: string) => display.get(path) ?? path,
    toFrame,
    toFrames: (paths: readonly string[]) => paths.map(toFrame),
  };
});

/** @canonical Translate between imported frame paths and display paths for animation playback */
export function posePaths(tree?: LiveTree) {
  if (!tree) return unchanged;
  const frames = poseTree(tree);
  return frames.projectStep === projectFrames ? indexedPaths(frames) : unchanged;
}
