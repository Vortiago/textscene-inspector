/**
 * A node of the live scene tree: a parsed node, or one the Instance root merge built
 * from two files (ADR-0013). Only the merge writes `scope`, so the parse tree the
 * linter reads never carries it.
 */
import type { SceneScope, TscnNode } from '../parser/types.js';
import type { SceneTilePlacement } from './tileset/sceneTilePlacement.js';
import type { Vector2 } from '../godot/math/vector.js';
import type { Transform2DColumns } from '../godot/math/transform2d.js';
import type { HandOffDecision } from '../parser/nodeOwner.js';
import type { UniqueNameTable } from './instanceNameTable.js';
import { resolveInstancePath } from './SubResourceResolver.js';

/**
 * A host child that its instance's graft could not seat inside the instance: the walk of its
 * `parent=` ended outside, or found nothing.
 */
export interface EscapedChild {
  /** The child as its instance held it, with the `instanceSubPath` its heading gave it. */
  readonly child: LiveNode;
  /** The scope the child's refs resolve in: the one of the file that wrote it. */
  readonly scope: SceneScope;
  /**
   * Where the walk ended: the path from the instance root, which climbs out with `..` and may end
   * in a `%Name` for the scene above to answer, or null where the walk found nothing.
   */
  readonly end: string | null;
}

export interface LiveNode extends TscnNode {
  /** The .tscn heading a further inherited scene can still override (packed_scene.cpp:227-231). */
  readonly glbHost?: Pick<TscnNode, 'instance' | 'type' | 'properties'>;
  // packed_scene.cpp:261-265,492,541
  readonly instancePropertyLayers?: readonly Record<string, string>[];
  /**
   * The scope this node's refs and its children's resolve against, where it differs from
   * the group's: the outer scene's for a node grafted from it, or the sub-scene's with
   * the resources an override added (`rehomeOverride`) for a node an override reached.
   */
  readonly scope?: SceneScope;
  children: LiveNode[];
  /**
   * Set by the merge on a collapsed instance: its `%Name` table, each key to the path below this
   * node that holds it. Godot keeps it on the instance root (node.cpp:2222-2234).
   */
  readonly uniqueNames?: UniqueNameTable;
  /** Set by the merge on a collapsed instance: `GraftedInstance.uniqueParentPlacements`. */
  readonly uniqueParentPlacements?: ReadonlyMap<string, string>;
  /**
   * Set by the merge on a collapsed instance: the host children it could not seat inside itself, in
   * the order of their headings. The file that wrote them seats them (`seatEscaped`).
   */
  readonly escaped?: readonly EscapedChild[];
  /**
   * Set by the merge on a collapsed instance: what its grafts decided for each hand-off. Where one is
   * handed off, the frame that holds the copy awaiting it lands that copy (`ownerHandOff`).
   */
  readonly handOffDecisions?: readonly HandOffDecision[];
  /**
   * Set on an instance by the file that seated the host children the instance handed back: where each
   * went, keyed like `uniqueParentPlacements`, with the path climbing out of the instance with `..`.
   */
  readonly seatedPlacements?: ReadonlyMap<string, string>;
  /**
   * Set on a host child that the graft re-anchored at a nested instance: the child as the first
   * instance held it. The file that seats the child from there removes this one (`hostChildOf`).
   */
  readonly reanchoredFrom?: LiveNode;
  readonly glbTargetPath?: string;
  /**
   * Set on a node a tile layer instantiates for a scene tile: the edited scene owns neither it nor
   * what it holds, so a click on it selects no node of its own.
   */
  readonly isUnowned?: boolean;
  /** Set on the instance a tile layer adds for a scene tile: where its merged root is placed. */
  readonly sceneTile?: SceneTilePlacement;
  /**
   * Set on an unowned node that registers no group, where it sits in its parent: the root of a
   * scene tile with a Node2D root, or a TileMap's layer at the identity. A y-sort sorts the node on
   * it (`renderer_canvas_cull.cpp:131`).
   */
  readonly placedPose?: Transform2DColumns;
  /** Set on a scene tile's merged Control root: the `map_to_local` its layer moves it by (`tile_map_layer.cpp:1636`). */
  readonly controlPositionShift?: Vector2;
}

/** @canonical The class a live node exposes to Godot casts, independent of its render component */
export function liveClassOf(node: LiveNode): string {
  return node.glbHost?.type ?? node.type;
}

/** @canonical The .tscn heading that supplies parent space and overrides for a collapsed GLB */
export function instanceHeadingOf(node: LiveNode, children = node.children): LiveNode {
  return node.glbHost ? { ...node, ...node.glbHost, glbHost: undefined, children } : node;
}

/** The host child `node` stands for: itself, or the child it is the re-anchored copy of. */
export function hostChildOf(node: LiveNode): LiveNode {
  return node.reanchoredFrom ?? node;
}

/**
 * The scope a node's refs and its children's resolve against: its own, else its group's.
 * A group does not stamp its children with it: solve-tree maps key on the raw node, and a copy breaks them.
 */
export function scopeOf(node: LiveNode, groupScope: SceneScope): SceneScope {
  return node.scope ?? groupScope;
}

/**
 * `node` stamped with `scope` where it carries none: a node moved into another scene's tree keeps
 * the pools of the file that authored it.
 */
export function withFallbackScope(node: LiveNode, scope: SceneScope): LiveNode {
  return node.scope ? node : { ...node, scope };
}

/**
 * The `res://` path of the scene `node` instances, its ref resolved in the scope of the file that
 * authored it ({@link scopeOf}). Null for a node with no instance ref, or a ref that scope does not
 * declare.
 */
export function liveInstancePath(node: LiveNode, groupScope: SceneScope): string | null {
  if (!node.instance) return null;
  return resolveInstancePath(node.instance, scopeOf(node, groupScope).externalResources);
}
