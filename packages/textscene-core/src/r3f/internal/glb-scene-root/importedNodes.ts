import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { GltfSceneNode } from '../../../godot/import/gltfImportScene';
import {
  identityTransform3D,
  sameTransform3D,
  storedTransform3D,
  type Transform3D,
} from '../../../godot/math/transform3d';
import { insertAtIndex } from '../../../godot/scene/siblingIndex';
import { stringLiteral } from '../../../godot/string/string';
import { transform3DText } from '../../../godot/variant/transform3DVariant';
import { parseNode3D } from '../../../nodes/base/node3d/parser';
import { parseBoneAttachment3D } from '../../../nodes/3d/skeleton/boneattachment3d/parser';
import type { BoneAttachment3DProperties } from '../../../nodes/3d/skeleton/boneattachment3d/types';
import { parseSkeleton3D } from '../../../nodes/3d/skeleton3d/parser';
import { BonePoses, type Bone } from '../../../nodes/3d/skeleton3d/skeletonPose';
import type { Skeleton3DProperties } from '../../../nodes/3d/skeleton3d/types';
import { headingFile, headingLine, overlayPropertyWrites } from '../../../parser/overridePropertyWrites';
import type { SceneScope } from '../../../parser/types';
import {
  godotScene,
  importedBoneTables,
  isImportedRootVisible,
} from '../../../resources/formats/glb/godotNodes';
import { scopeOf, type LiveNode } from '../../../resources/liveNode';
import { rehomeOverride } from '../../../resources/rehomeOverride';
import { boneTextsOf } from '../../../scene/listed/skeletonBones';
import { nodeNameOf, parentPathOf, SCENE_ROOT_PATH } from '../../../utils/nodePath';
import { objectLocalTransform3D } from '../../nodeTreeTransforms';
import { seatAttached } from './glbHierarchy';
import { glbOverridePath } from './glbNodeOverrides';

const IDENTITY = identityTransform3D();

/** A large glTF has thousands of transforms and few readers of their text, so the first read writes it. */
function transformTexts(transform: Transform3D | null): Record<string, string> {
  if (!transform || sameTransform3D(transform, IDENTITY)) return {};
  let text: string | undefined;
  const get = () => (text ??= transform3DText(transform));
  return Object.defineProperty({}, 'transform', { enumerable: true, configurable: true, get });
}

const headingNamed = (name: string) => ({ type: 'node', attributes: { name } });

/** `node` as a scene file would hold it, with its values both as text and parsed. */
function liveNodeOf(
  node: GltfSceneNode,
  transform = node.transform,
  texts: Record<string, string> = {},
  parsed: Record<string, unknown> = {}
): LiveNode {
  const name = nodeNameOf(node.path);
  return {
    name,
    type: node.className,
    importedAs: node.kind,
    children: [],
    // A spread reads the text.
    rawProperties: Object.assign(transformTexts(transform), node.properties, texts),
    properties: {
      ...parseNode3D(headingNamed(name), node.properties),
      ...parsed,
      transform: transform ?? undefined,
    },
  };
}

function skeletonNodeOf(node: GltfSceneNode, bones: readonly Bone[]): LiveNode {
  return liveNodeOf(node, node.transform, boneTextsOf(bones), {
    bones: [...bones],
    showRestOnly: false,
    motionScale: 1,
    animatePhysicalBones: true,
  } satisfies Partial<Skeleton3DProperties>);
}

// bone_attachment_3d.cpp:311
/** `transform` is the global pose of the bone. */
function attachmentNodeOf(
  node: GltfSceneNode,
  transform: Transform3D,
  boneIdx: number,
  boneName: string
): LiveNode {
  const texts = { bone_name: stringLiteral(boneName), bone_idx: String(boneIdx) };
  return liveNodeOf(node, transform, texts, {
    boneIdx,
    boneName,
    overridePose: false,
    useExternalSkeleton: false,
  } satisfies Partial<BoneAttachment3DProperties>);
}

type BoneTables = NonNullable<ReturnType<typeof importedBoneTables>>;
const NO_TABLES: BoneTables = new Map();

/** The nodes of one import by path, a parent before its children, which no node here lists. */
const packedNodes = perObject((scene: readonly GltfSceneNode[]) =>
  perObject((tables: BoneTables): ReadonlyMap<string, LiveNode> => {
    const nodes = new Map<string, LiveNode>();
    const rigs = new Map<string, { joints: readonly number[]; bones: readonly Bone[]; poses: BonePoses }>();
    for (const node of scene) {
      const bones = tables.get(node.path);
      const rig = node.kind === 'boneAttachment' && rigs.get(parentPathOf(node.path) ?? SCENE_ROOT_PATH);
      if (node.bones && bones) {
        rigs.set(node.path, { joints: node.bones, bones, poses: new BonePoses(bones, false) });
        nodes.set(node.path, skeletonNodeOf(node, bones));
      } else if (rig) {
        const bone = rig.joints.indexOf(node.gltfNode);
        nodes.set(node.path, attachmentNodeOf(node, rig.poses.globalPose(bone), bone, rig.bones[bone]!.name));
      } else {
        nodes.set(node.path, liveNodeOf(node));
      }
    }
    return nodes;
  })
);

/** `node` with the writes of `heading` over the import's, resource references in `node`'s scope. */
function withOverride(node: LiveNode, heading: LiveNode, hostScope: SceneScope): LiveNode {
  const own = scopeOf(node, hostScope);
  const from = scopeOf(heading, hostScope);
  const { raw: written, scope } =
    from === own
      ? { raw: heading.rawProperties, scope: own }
      : rehomeOverride(heading.rawProperties, from, own);
  const rawProperties = overlayPropertyWrites(node.rawProperties, written);
  const layer = { written, file: headingFile(written), line: headingLine(written) };
  const properties = parsedOver(node, rawProperties, layer);
  // The text of an unwritten import pose holds the same value, which a second parse only copies.
  if (written.transform === undefined || !properties.transform) {
    properties.transform = node.properties.transform;
  }
  return { ...node, rawProperties, properties, ...(scope !== own && { scope }) };
}

function parsedOver(
  node: LiveNode,
  rawProperties: Record<string, string>,
  layer: { written: Record<string, string>; file: symbol | undefined; line: number }
): LiveNode['properties'] {
  const heading = headingNamed(node.name);
  if (node.importedAs === 'skeleton') {
    const held = node.properties as Skeleton3DProperties;
    return parseSkeleton3D(heading, rawProperties, { ...layer, held });
  }
  if (node.importedAs === 'boneAttachment') {
    const held = node.properties as BoneAttachment3DProperties;
    return parseBoneAttachment3D(heading, rawProperties, { ...layer, held });
  }
  return parseNode3D(heading, rawProperties);
}

const rootPlacement = perObject((root: THREE.Object3D) => {
  const transform = storedTransform3D(objectLocalTransform3D(root));
  return { transform, texts: transformTexts(transform) };
});

/** `node`, an instance of `root`, at the import transform of the GLB root where its heading writes none. */
export function withImportedPlacement(node: LiveNode, root: THREE.Object3D): LiveNode {
  if (node.properties.transform || node.rawProperties.transform !== undefined) return node;
  const { transform, texts } = rootPlacement(root);
  if (!('transform' in texts)) return node;
  const rawProperties = overlayPropertyWrites(node.rawProperties, texts);
  return { ...node, rawProperties, properties: { ...node.properties, transform } };
}

/** @canonical An instance of a GLB, hidden where the import hides its root and no heading shows it */
export function withImportedVisibility(node: LiveNode, root: THREE.Object3D): LiveNode {
  if (node.rawProperties.visible !== undefined || isImportedRootVisible(root)) return node;
  const rawProperties = overlayPropertyWrites(node.rawProperties, { visible: 'false' });
  return { ...node, rawProperties, properties: { ...node.properties, visible: false } };
}

/** What an instance of a GLB adds to the nodes of the import. */
interface InstanceChildren {
  /** The headings that name a node of the import, in file order. */
  readonly overrides: readonly LiveNode[];
  /** The typed nodes below a node of the import, which `glbTargetPath` names. */
  readonly attached: readonly LiveNode[];
  /** The typed nodes below the GLB root itself. */
  readonly rest: readonly LiveNode[];
}

function nodesWith(
  packed: ReadonlyMap<string, LiveNode>,
  { overrides, attached, rest }: InstanceChildren,
  hostScope: SceneScope
): LiveNode[] {
  const nodes = new Map(packed);
  for (const override of overrides) {
    const path = glbOverridePath(override);
    const node = nodes.get(path);
    if (node) nodes.set(path, withOverride(node, override, hostScope));
  }
  const top: LiveNode[] = [];
  for (const [path, node] of nodes) {
    const linked = { ...node, children: [] };
    nodes.set(path, linked);
    (nodes.get(parentPathOf(path) ?? SCENE_ROOT_PATH)?.children ?? top).push(linked);
  }
  seatAttached(attached, (path) => nodes.get(path)?.children);
  for (const node of rest) insertAtIndex(top, node);
  return top;
}

const NOTHING_ADDED: InstanceChildren = { overrides: [], attached: [], rest: [] };
const NO_SCOPE: SceneScope = { externalResources: [], internalResources: [] };

/** Shared by every instance that adds nothing, so a write to it throws. */
const plainNodes = perObject((packed: ReadonlyMap<string, LiveNode>) =>
  freezeNodes(nodesWith(packed, NOTHING_ADDED, NO_SCOPE))
);

function freezeNodes(nodes: LiveNode[]): LiveNode[] {
  for (const node of nodes) {
    freezeNodes(node.children);
    Object.freeze(node);
  }
  return Object.freeze(nodes) as LiveNode[];
}

/**
 * The children of the GLB root `root`: the nodes Godot's importer builds, under what the instance adds.
 *
 * @canonical The children of a GLB root
 */
export function glbSceneRootChildren(
  root: THREE.Object3D,
  added: InstanceChildren = NOTHING_ADDED,
  hostScope: SceneScope = NO_SCOPE
): LiveNode[] {
  const addsNothing = !added.overrides.length && !added.attached.length && !added.rest.length;
  const packed = packedNodes(godotScene(root))(importedBoneTables(root) ?? NO_TABLES);
  return addsNothing ? plainNodes(packed) : nodesWith(packed, added, hostScope);
}
