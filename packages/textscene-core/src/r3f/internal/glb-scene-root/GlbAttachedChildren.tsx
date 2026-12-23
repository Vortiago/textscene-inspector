/**
 * Renders the typed nodes an instancing scene adds inside a GLB, each under the GLB object its
 * parent path names. Godot adds such a node to the node that path resolves to, then moves it to its
 * `index=` among that node's children (`packed_scene.cpp:157-165`, `:540-545`), so it takes that
 * object's transform and visibility, and that place in tree order. The instancing node's scene
 * authored it, so it sits at that scene's level, not the GLB's.
 */
import { useMemo, type ReactNode } from 'react';
import type * as THREE from 'three';
import { updateAtPlacedNode } from '../../../resources/formats/glb/skinnedMeshSpace';
import { importedPlayerPath } from '../../../resources/formats/glb/godotNodes';
import type { LiveNode } from '../../../resources/liveNode';
import { joinPath, pathUnder, SCENE_ROOT_PATH } from '../../../utils/nodePath';
import { DispatchedNode } from '../../NodeDispatcher';
import { AttachedToObject, ParentTypeProvider, useWorldRoot } from '../../parentSpaceScope';
import { VisibilityParentProvider } from '../../visibilityRange/VisibilityParentContext';
import { TreeOrderProvider, useTreeOrder, type TreeOrder } from '../../contexts/TreeOrderContext';
import { GLB_ROOT_INDEX, glbChildren, type GlbObjectEntry } from './glbHierarchy';
import type { GlbNodeLink, GlbRoot } from './glbNodeLinks';
import { isApplicableGlbOverride, resolveGlbAttachments, type GlbAttachment } from './glbNodeOverrides';
import { sceneSizeBelow } from './glbNodeUnits';
import { warn } from '@textscene/utils/logger';

interface AttachedChild {
  node: LiveNode;
  /** The path the tree shows the node at, and its object registers under: below its GLB parent's. */
  path: string;
  target: THREE.Object3D;
  /** What the node escapes or stays in: a GLB object is a Node3D in Godot, and its AnimationPlayer a Node. */
  parentType: GlbAttachment['parentType'];
  scale: number;
  order: TreeOrder;
  /** The visibility parent the target passes on (`node_3d.cpp:1307-1318`), or null for none. */
  visibilityParent: string | null;
}

interface GlbAttachedChildrenProps {
  /** The cached display walk from before the instance split its joints. */
  entries: readonly GlbObjectEntry[];
  /**
   * The mounted GLB's objects as `glbNodeLinks` reads them, one link per `flattenGlbObjects`
   * entry, which `root.overrides` address into.
   */
  links: readonly GlbNodeLink[];
  root: GlbRoot;
}

export function GlbAttachedChildren({ entries, links, root }: GlbAttachedChildrenProps): ReactNode {
  const rootOrder = useTreeOrder();
  const worldRoot = useWorldRoot();
  const attached = useMemo(
    () => attachedChildren(entries, links, root, rootOrder),
    [entries, links, root, rootOrder]
  );
  return attached.map(({ node, path, target, parentType, scale, order, visibilityParent }) => (
    <AttachedToObject
      key={path}
      target={parentType === 'AnimationPlayer' ? (worldRoot ?? target) : target}
      scale={scale}
      updateMatrix={updateAtPlacedNode(target)}
    >
      <ParentTypeProvider value={parentType}>
        <VisibilityParentProvider value={visibilityParent}>
          <TreeOrderProvider order={order}>
            <DispatchedNode node={node} path={path} />
          </TreeOrderProvider>
        </VisibilityParentProvider>
      </ParentTypeProvider>
    </AttachedToObject>
  ));
}

/**
 * Each typed node of `overrides` with the GLB object its parent path resolves to, in authored
 * order. A path that names no object drops its node, with a warning.
 */
function attachedChildren(
  entries: readonly GlbObjectEntry[],
  links: readonly GlbNodeLink[],
  root: GlbRoot,
  rootOrder: TreeOrder
): AttachedChild[] {
  // The common GLB has none, so nothing below runs for it. A GLB opened as the scene has no
  // instancing node to address into it.
  if (root.path === null || root.overrides.every(isApplicableGlbOverride)) return [];
  const rootPath = root.path;
  const { attached: placed, rest } = resolveGlbAttachments(entries, root.overrides);
  warnUnattached(rest);
  const orders = attachedOrders(entries, rootOrder, root.overrides, placed);
  return placed.map(({ node, target, host, parentPath, parentType }) => ({
    node,
    path: joinPath(pathUnder(rootPath, parentPath), node.name),
    target: host,
    parentType,
    scale: sceneSizeBelow(entries, parentPath),
    order: orders.get(node)!,
    visibilityParent: parentType === 'Node3D' ? visibilityParentAt(target, links, root) : null,
  }));
}

const visibilityParentAt = (target: number, links: readonly GlbNodeLink[], root: GlbRoot) =>
  target === GLB_ROOT_INDEX ? root.visibilityParent : links[target]!.place.parentPath;

/** Warns for each typed node of `unattached`, whose parent path names no GLB object. */
function warnUnattached(unattached: readonly LiveNode[]): void {
  for (const node of unattached) {
    if (isApplicableGlbOverride(node)) continue;
    warn(
      `[GlbAttachedChildren] "${node.instanceSubPath}" matches nothing in the loaded GLB, so "${node.name}" is dropped`
    );
  }
}

/** An attachment follows its preceding sibling's subtree, or the target itself when first. */
function attachedOrders(
  entries: readonly GlbObjectEntry[],
  rootOrder: TreeOrder,
  overrides: readonly LiveNode[],
  placed: readonly GlbAttachment[]
): Map<LiveNode, TreeOrder> {
  const orders = new Map<LiveNode, TreeOrder>();
  const children = glbChildren(
    entries,
    overrides,
    placed.map(({ node }) => node)
  );
  // A reparented mesh can precede its logical sibling in the physical draw list.
  let after = GLB_ROOT_INDEX;
  function visit(path: string) {
    for (const child of children.get(path)!) {
      if ('entry' in child) {
        after = Math.max(after, child.entry.index);
        visit(child.path);
      } else {
        orders.set(child, [...rootOrder, after, orders.size]);
      }
    }
  }
  visit(SCENE_ROOT_PATH);
  const player = importedPlayerPath(entries[0]!.root);
  if (player !== null) visit(player);
  return orders;
}
