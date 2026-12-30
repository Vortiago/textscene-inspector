/**
 * The scope a node draws in when its parent's transform and visibility do not reach it
 * (`godot/scene/parentSpace.ts`), such as a plain Node or a CanvasItem under a Node3D. Such a node's three
 * object moves to the nearest world root, outside every ancestor group: its viewport's, or its
 * CanvasLayer's, whose canvas a canvas root draws on. Three hides a whole subtree below one
 * invisible object, and Godot does not.
 */

import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { extend } from '@react-three/fiber';
import * as THREE from 'three';
import { NodeOverlayObject, SpaceAnchoredObject } from './SpaceAnchoredObject';
import type { TscnNode } from '../parser/types.js';
import { spaceFamilyOf, type SpaceFamily } from '../godot/scene/parentSpace.js';
import { isTopLevelItem } from './canvasPaintOrder.js';
import { nodeEscapesParent } from './nodeEscapesParent.js';
import { CanvasSpaceProvider } from './canvasRootScope.js';

const WorldRootContext = createContext<THREE.Object3D | null>(null);
WorldRootContext.displayName = 'WorldRootContext';

/** The object the viewport's scene tree hangs from, or `null` outside a dispatcher. */
export function useWorldRoot(): THREE.Object3D | null {
  return useContext(WorldRootContext);
}

export function WorldRootProvider({ value, children }: { value: THREE.Object3D; children: ReactNode }) {
  return <WorldRootContext.Provider value={value}>{children}</WorldRootContext.Provider>;
}

/**
 * Mounts a world root and publishes it to `children`. An Object3D, not a Group: three takes
 * `groupOrder` from the nearest Group, so this resets no canvas key. It exists from the first
 * render, so a node that escapes has somewhere to go at once. `NodeDispatcher` and each CanvasLayer
 * mount it before their children, with no transform of its own, so three updates it first.
 */
export function WorldRoot({ children }: { children: ReactNode }) {
  const [root] = useState(() => new THREE.Object3D());
  return (
    <>
      <primitive object={root} />
      <WorldRootProvider value={root}>{children}</WorldRootProvider>
    </>
  );
}

const ParentTypeContext = createContext<string | null>(null);
ParentTypeContext.displayName = 'ParentTypeContext';

/** The type of the node that renders this subtree, which is the node itself inside its own component. */
function useParentType(): string | null {
  return useContext(ParentTypeContext);
}

const OwnParentTypeContext = createContext<string | null>(null);
OwnParentTypeContext.displayName = 'OwnParentTypeContext';

/** @canonical The type of the parent of the node whose component calls this, null for a scene root */
export function useOwnParentType(): string | null {
  return useContext(OwnParentTypeContext);
}

/** The space family of the node rendering this subtree. */
export function useParentSpaceFamily(): SpaceFamily | null {
  const parentType = useParentType();
  return parentType === null ? null : spaceFamilyOf(parentType);
}

/** Gives the type of a node to its children, and that of its parent to its own component. */
export function ParentTypeProvider({ value, children }: { value: string; children: ReactNode }) {
  return (
    <OwnParentTypeContext.Provider value={useParentType()}>
      <ParentTypeContext.Provider value={value}>{children}</ParentTypeContext.Provider>
    </OwnParentTypeContext.Provider>
  );
}

/**
 * Wraps a node's whole render, moving it to the world root when it escapes its parent. A node that
 * nests normally gets no wrapper. Outside a dispatcher there is no world root, and the node stays
 * where it is.
 */
export function ParentSpaceScope({ node, children }: { node: TscnNode; children: ReactNode }) {
  const escapes = nodeEscapesParent(node, useParentSpaceFamily());
  const worldRoot = useWorldRoot();
  if (!escapes || !worldRoot) return <>{children}</>;
  // No ancestor CanvasItem transform reaches the world root, so the CanvasSpace a canvas root
  // inside inverts is empty.
  return (
    <AttachedToObject target={worldRoot}>
      <CanvasSpaceProvider value={null}>{children}</CanvasSpaceProvider>
    </AttachedToObject>
  );
}

/**
 * Moves only the three object, not the React subtree: an R3F portal would hand every component
 * inside its own `scene`, which WorldEnvironment, Decal and the light helpers write to. R3F calls a
 * function `attach` on every mount and reorder, and its cleanup on removal. An `object3D`, not a
 * group, so no canvas key resets. The key remounts it into a new target.
 */
export function AttachedToObject({
  target,
  scale = 1,
  updateMatrix,
  children,
}: {
  target: THREE.Object3D;
  scale?: number;
  /** Set where the matrix of `target` is not that of its node. R3F keeps a removed one, so never drop it. */
  updateMatrix?: THREE.Object3D['updateMatrix'];
  children: ReactNode;
}) {
  // Stable per target: R3F detaches and attaches again when the function changes.
  const attachToTarget = useCallback(
    (_parent: unknown, self: THREE.Object3D) => {
      target.add(self);
      return () => target.remove(self);
    },
    [target]
  );
  return (
    <object3D key={target.uuid} attach={attachToTarget} scale={scale} {...(updateMatrix && { updateMatrix })}>
      {children}
    </object3D>
  );
}

/** An element, not a `<primitive>`: R3F builds it from `args`, so it takes children like any group. */
const SpaceAnchored = extend(SpaceAnchoredObject);

/** Wraps a `top_level` Node3D's content so its parent's transform stops reaching it. */
export function TopLevelScope({ node, children }: { node: TscnNode; children: ReactNode }) {
  const worldRoot = useWorldRoot();
  const isTopLevel = isTopLevelItem(node) && spaceFamilyOf(node.type) === 'Node3D';
  if (!isTopLevel || !worldRoot) return <>{children}</>;
  return <SpaceAnchored args={[worldRoot]}>{children}</SpaceAnchored>;
}

const NodeOverlay = extend(NodeOverlayObject);

/** Draws `children` in the space of the node that renders it, whether or not that node is visible. */
export function VisibleOverlay({ children }: { children: ReactNode }) {
  const worldRoot = useWorldRoot();
  const [frame] = useState(() => new THREE.Object3D());
  if (!worldRoot) return <>{children}</>;
  return (
    <>
      <primitive object={frame} />
      <AttachedToObject target={worldRoot}>
        <NodeOverlay args={[frame]}>{children}</NodeOverlay>
      </AttachedToObject>
    </>
  );
}
