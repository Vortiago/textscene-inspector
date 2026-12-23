/**
 * Maps TscnNode.type strings to React components. Types self-register, as with
 * NodeRegistry. Re-registering a typeName overwrites without a warning, for HMR.
 */

import type { Rect2 } from '../godot/math/rect2';
import type React from 'react';
import type { TscnNode } from '../parser/types';
import type { LiveNode } from '../resources/liveNode';
import { nodeComponentRegistrations, poseModifierOf } from './nodeComponentRegistrations';
import type { CsgShapeRegistration } from './csg/csgRegistration';
import type { PlacedCell } from '../nodes/2d/tiles/shared/tileData';
import type { YSortItem } from './ySortItems';
import { descendsFromClass } from '../godot/classdb/classBaseTypes';
import { withGeometryInstance } from './visibilityRange/geometryInstance';
import { isInvisibleBase } from './invisibleBase';
import { TWO_D_UI_TYPES } from './controls/has2DUIContent';
import type { EditorIconRegistration } from './nodeIcon/editorIconRegistration';
import type { PoseModifierReader } from '../nodes/3d/skeleton3d/poseModifier';
import type { SelectsOnClick } from './editRect/selectsOnClick';

export interface NodeComponentProps {
  node: TscnNode;
  children?: React.ReactNode;
}

export type NodeComponent = React.ComponentType<NodeComponentProps>;

export interface NodeComponentRegistration {
  typeName: string;
  Component: NodeComponent;
  /**
   * True for CanvasItem types (sprites, tilemaps, 2D physics, Camera2D). The dispatcher
   * renders these only in the 2D canvas, never the 3D viewport, as Godot's editor does.
   */
  canvasItem?: boolean;
  /**
   * True for plain-`Node`-derived container types (Node, AnimationPlayer,
   * AudioStreamPlayer…): neither 2D nor 3D, so they pass through BOTH
   * workspaces and their children render wherever they belong.
   */
  container?: boolean;
  /**
   * Present for CSG types, exposing the node's solid as data so the boolean evaluator
   * can consume triangles rather than a React element. See csg/csgRegistration.ts.
   */
  csgShape?: CsgShapeRegistration;
  /**
   * Whether this type draws anything of its own. Defaults to `'draws'`.
   * `'transform-only'`: its runtime effect is nil or already implemented (ADR-0008).
   * A nil effect takes sheet status `linter-only`; an implemented driver (a
   * RemoteTransform relay, an AnimationPlayer's tracks) compares on `done` or
   * `limitation`.
   * `'pending'`: Godot draws or drives with it and this does not yet (ADR-0045), so
   * the badge and the sheet show a gap and the sheet is `unimplemented`.
   */
  // A pending type keeps its base component. An unregistered type would also lose
  // `visible` (`GenericNodeFallback`) and sit in both canvases (`drawsInWorkspace`),
  // so a 3D emitter would drag its subtree into the 2D one.
  renderIntent?: 'draws' | 'transform-only' | 'pending';
  /**
   * Declares that the type drives other nodes through a pass over the Live scene tree, which its
   * reader names (`useLiveScenePass`, ADR-0060): a RemoteTransform's target, a CSGPolygon3D's path,
   * a MeshInstance3D's skeleton. The registry runs nothing.
   */
  scenePass?: true;
  /**
   * Present for a CanvasItem that the y-sort pass decomposes into per-row
   * groups rather than dispatching whole (a TileMapLayer): what to read off the
   * node, and the component that draws one group. See `YSortDispatcher`.
   */
  ySortGroup?: YSortGroupRegistration;
  /**
   * The billboard icon Godot's 3D editor draws at the node's origin (ADR-0056). The dispatcher
   * mounts it inside the node's transform for every render intent, so a `pending` or `transform-only`
   * type keeps its status.
   */
  editorIcon?: EditorIconRegistration;
  /**
   * Present for a SkeletonModifier3D type: reads the node into the edit the Skeleton3D pass runs on
   * its pose. The type also registers a `live` scene pass, because the edit reads other nodes.
   */
  poseModifier?: PoseModifierReader;
  /** `_edit_get_rect` of a 2D type that draws nothing, off its properties. Null is `_edit_use_rect` false. */
  editRect?: (raw: Readonly<Record<string, string>>) => Rect2 | null;
  selectsOnClick?: SelectsOnClick;
}

export interface YSortGroupDescription {
  tileSetRef: string;
  ySortOrigin: number;
  cells: readonly PlacedCell[] | null;
}

interface YSortGroupRegistration {
  describe: (node: TscnNode) => YSortGroupDescription;
  /** The node as its own rows draw it when it roots a sort: a child canvas item of the group it placed. */
  asRootRows: (node: TscnNode) => TscnNode;
  /** Draws one row at the draw sequence of the `PaintFrameProvider` above it, at the row's node path. */
  Renderer: React.ComponentType<{ item: YSortItem; node: TscnNode }>;
  /** Draws what the layer holds once, not per row, beside its rows at the layer's node path. */
  LayerParts?: React.ComponentType<{ node: TscnNode }>;
}

/**
 * The badge reads the declared intent, so it must agree with the component: a `pending` gap
 * mounts only an invisible base, and a `draws` type draws. The one exception is the 3D
 * pass-through (`container`) of a 2D-UI type, which its Control component draws.
 */
function assertIntentMatchesComponent({
  typeName,
  Component,
  renderIntent = 'draws',
  container,
}: NodeComponentRegistration) {
  const mountsBase = isInvisibleBase(Component);
  if (renderIntent === 'pending' && !mountsBase) {
    throw new Error(
      `${typeName}: renderIntent 'pending' expects an invisible base, got a component that draws`
    );
  }
  if (renderIntent === 'draws' && mountsBase && !(container && TWO_D_UI_TYPES.has(typeName))) {
    throw new Error(
      `${typeName}: renderIntent 'draws' expects a component that draws, got an invisible base`
    );
  }
}

class NodeComponentRegistryImpl {
  // The whole registration is stored and answers every flag, so a new flag needs no
  // plumbing in `register` or `clear`.
  private readonly registry = nodeComponentRegistrations;
  private registrations = 0;
  /** Written only by `registerGlbRoot` and `clear`. */
  private glbRoot: NodeComponent | undefined;

  /** Moves on each registration, so a reader that caches an answer of the registry knows it is stale. */
  get version(): number {
    return this.registrations;
  }

  /**
   * A GeometryInstance3D type's component is mounted inside the node's place in the scene cull,
   * drawn or not, so every such type takes part in the visibility range.
   */
  register(registration: NodeComponentRegistration): void {
    assertIntentMatchesComponent(registration);
    const { typeName, Component } = registration;
    const mounted = descendsFromClass(typeName, 'GeometryInstance3D')
      ? withGeometryInstance(Component)
      : Component;
    this.registry.register(typeName, { ...registration, Component: mounted });
    this.registrations += 1;
  }

  /** The one component that no class names: a GLB root is a Node3D, and its file says what it draws. */
  registerGlbRoot(Component: NodeComponent): void {
    this.glbRoot = Component;
    this.registrations += 1;
  }

  get(typeName: string): NodeComponent | undefined {
    return this.registry.get(typeName)?.Component;
  }

  /** The component that draws `node`, or undefined when its class registers none. */
  componentOf(node: LiveNode): NodeComponent | undefined {
    return node.glbPath === undefined ? this.get(node.type) : this.glbRoot;
  }

  /** True when the type registered as CanvasItem (2D-canvas world content). */
  isCanvasItem(typeName: string): boolean {
    return this.registry.get(typeName)?.canvasItem === true;
  }

  /** True when the type registered as a workspace-neutral container. */
  isContainer(typeName: string): boolean {
    return this.registry.get(typeName)?.container === true;
  }

  /** True for an unregistered type or a container: the dispatcher mounts it in either workspace. */
  passesThrough(typeName: string): boolean {
    const registration = this.registry.get(typeName);
    return registration === undefined || registration.container === true;
  }

  /** True when the type takes part in CSG boolean evaluation. */
  isCsgShape(typeName: string): boolean {
    return this.registry.get(typeName)?.csgShape !== undefined;
  }

  /** The declared intent, or undefined when the type registers no component. */
  renderIntentOf(typeName: string): NodeComponentRegistration['renderIntent'] | undefined {
    const registration = this.registry.get(typeName);
    return registration === undefined ? undefined : (registration.renderIntent ?? 'draws');
  }

  /** The icon registration of a type, or undefined when Godot's editor draws no icon for it. */
  editorIconOf(typeName: string): EditorIconRegistration | undefined {
    return this.registry.get(typeName)?.editorIcon;
  }

  /** The pose modifier reader of a type, or undefined when it is not a SkeletonModifier3D. */
  poseModifierOf(typeName: string): PoseModifierReader | undefined {
    return poseModifierOf(typeName);
  }

  editRectOf(typeName: string): NodeComponentRegistration['editRect'] {
    return this.registry.get(typeName)?.editRect;
  }

  selectsOnClickOf(typeName: string): NodeComponentRegistration['selectsOnClick'] {
    return this.registry.get(typeName)?.selectsOnClick;
  }

  getYSortGroup(typeName: string): YSortGroupRegistration | undefined {
    return this.registry.get(typeName)?.ySortGroup;
  }

  /** The CSG registration for a type, or undefined when it is not a CSG shape. */
  getCsgShape(typeName: string): CsgShapeRegistration | undefined {
    return this.registry.get(typeName)?.csgShape;
  }

  getAllTypeNames(): string[] {
    return this.registry.getAllTypeNames();
  }

  /** Every type that registers a scene pass: each acts on nodes other than its own. */
  scenePassTypeNames(): ReadonlySet<string> {
    return new Set(
      this.registry.getAllTypeNames().filter((typeName) => this.registry.get(typeName)?.scenePass)
    );
  }

  clear(): void {
    this.registry.clear();
    this.glbRoot = undefined;
    this.registrations += 1;
  }
}

export const nodeComponentRegistry = new NodeComponentRegistryImpl();
