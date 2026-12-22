/**
 * Graft a host scene's deep children into the `.tscn` sub-scene it instanced, where
 * `sceneTreeBuilder` stopped at the instance node with an `instanceSubPath`. The GLB
 * flavour needs its own tolerant matcher. It must stay pure: the sub-scene is a shared
 * cache entry, so this copies along the changed spine and shares everything else.
 */

import type { SceneScope } from '../parser/types';
import type { HandOffDecision } from '../parser/nodeOwner';
import { hostChildOf, scopeOf, withFallbackScope, type EscapedChild, type LiveNode } from './liveNode';
import { deepestSeated, mayNameGlbObject } from './childSeat';
import { layerRawOverride } from './layerRawOverride';
import { rehomeOverride } from './rehomeOverride';
import { warn } from '@textscene/utils/logger';
import {
  endAboveRoot,
  InstanceNameTable,
  OUTSIDE,
  type InstanceNames,
  type UniqueNameTable,
} from './instanceNameTable';
import { UNIQUE_NODE_PREFIX } from '../godot/string/nodePath';
import { contentTrailSegment } from '../parser/idTrail';
import { joinPath } from '../utils/nodePath';
import { enteredThroughBase, followedChild } from './parentContentTrail';
import { addAtIndex, insertAtIndex } from '../godot/scene/siblingIndex';

/** The two scopes a graft joins. */
export interface InstanceScopes {
  /** The host scene's, which the host children were authored against. */
  outer: SceneScope;
  /** The sub-scene's, which its own nodes resolve against. */
  content: SceneScope;
}

/** An instanced sub-scene's root children with its host's children grafted in, and its `%Name` facts. */
export interface GraftedInstance {
  readonly children: LiveNode[];
  /** The instance's table once every host setting has landed. */
  readonly uniqueNames: UniqueNameTable;
  /**
   * Each host child whose sub-path passes through a `%Name`, spelt `subPath/name` as authored, to
   * the path below the root the graft placed it at, as of its heading.
   */
  readonly uniqueParentPlacements: ReadonlyMap<string, string>;
  /** The host children whose `parent=` walk leaves the instance or finds nothing, as of their headings. */
  readonly escaped: readonly EscapedChild[];
  /** What this graft decided for each hand-off its settings carry, in file order. */
  readonly handOffDecisions: readonly HandOffDecision[];
}

/**
 * The sub-scene root's children with the host's overrides folded in. A grafted node
 * carries the outer scope, and a node an override reached carries its own scope plus
 * the resources an override names (`rehomeOverride`).
 *
 * @param rootChildren the loaded sub-scene root's children (never mutated)
 * @param hostChildren the instancing node's children, deep and direct alike
 * @param names the sub-scene's own `%Name` table and the settings the instance carries
 */
export function graftInstanceChildren(
  rootChildren: readonly LiveNode[],
  hostChildren: readonly LiveNode[],
  scopes: InstanceScopes,
  names: InstanceNames
): GraftedInstance {
  const graft = new Graft(rootChildren, scopes, names);
  for (const [index, hosted] of hostChildren.entries()) {
    // A setting lands at its heading, so only the host children written after it read it.
    graft.landUpTo(index);
    graft.seat(hosted);
  }
  return graft.finish(hostChildren.length);
}

/** One graft in progress: the instance's children, which each host child changes in turn. */
class Graft {
  /** Written only by `landUpTo` and the seating of a host child. */
  private grafted: LiveNode[];
  private readonly table: InstanceNameTable;
  private readonly placements = new Map<string, string>();
  private readonly escaped: EscapedChild[] = [];
  // Added last, so no later heading lands on one: an unmatched override, or a child its base finds later.
  private readonly unseated: LiveNode[] = [];

  constructor(
    rootChildren: readonly LiveNode[],
    private readonly scopes: InstanceScopes,
    private readonly names: InstanceNames
  ) {
    this.grafted = [...rootChildren];
    this.table = new InstanceNameTable(names, this.placements);
  }

  landUpTo(settingCount: number): void {
    this.grafted = this.table.landUpTo(this.grafted, settingCount);
  }

  finish(settingCount: number): GraftedInstance {
    return {
      children: [...this.table.landUpTo(this.grafted, settingCount), ...this.unseated],
      uniqueNames: this.table,
      uniqueParentPlacements: this.placements,
      escaped: this.escaped,
      handOffDecisions: this.table.handOffDecisions,
    };
  }

  /** Seats `hosted`, and records where under `key`, the path a setting for it names. */
  seat(hosted: LiveNode, key = placementKey(hosted)): void {
    const { child, status } = followedChild(hosted, this.names.followTrail);
    // A child re-anchored at a nested instance keeps the scene it was authored in.
    const stamped = withFallbackScope(child, this.scopes.outer);
    if (status === 'waiting') this.unseated.push(stamped);
    else if (status === 'missing') this.escaped.push({ child, scope: stamped.scope!, end: null });
    else if (child.instanceSubPath) this.seatAtSubPath(child, stamped, key);
    else this.seatDirect(child, stamped, key);
  }

  private seatDirect(child: LiveNode, stamped: LiveNode, key: string | undefined): void {
    const folded = child.overridesExistingNode ? this.foldedAt([child.name], stamped) : null;
    if (folded) this.grafted = folded;
    else if (child.overridesExistingNode) this.unseated.push(stamped);
    else {
      // A GLB root applies `index=` itself, among the objects of the GLB.
      if (this.names.hasGlbBase) this.grafted.push(stamped);
      else insertAtIndex(this.grafted, stamped);
      if (key) this.placements.set(key, child.name);
    }
  }

  private seatAtSubPath(child: LiveNode, stamped: LiveNode, key: string | undefined): void {
    const subPath = child.instanceSubPath!;
    const segments = this.table.walk(subPath, this.grafted);
    const inside = segments?.[0] === OUTSIDE ? null : segments;
    // The stamp is a copy, so it names the child that the instance holds (`withoutHostChildren`).
    const next = inside && this.seatedBelow(inside, { ...stamped, reanchoredFrom: hostChildOf(child) });
    if (!inside || !next) {
      this.seatUnwalked(child, stamped, segments, key);
      return;
    }
    this.grafted = next;
    if (key) this.placements.set(key, joinPath(inside.join('/'), child.name));
  }

  private seatedBelow(parent: readonly string[], stamped: LiveNode): LiveNode[] | null {
    const { grafted, names, scopes } = this;
    if (!names.hasGlbBase) return graftAt(grafted, parent, stamped, scopes.content);
    // The list holds a node that the base adds below a GLB object, so its seat names it, not its place.
    const reached = deepestSeated(grafted, parent, (sibling) => !sibling.overridesExistingNode);
    if (reached) {
      const rest = parent.slice(reached.length);
      return graftBelow(grafted, reached.index, rest, stamped, scopes.content);
    }
    return stamped.overridesExistingNode ? this.foldedAt([...parent, stamped.name], stamped) : null;
  }

  /** The children with the override `stamped` folded onto the one at `path`, or null where none sits. */
  private foldedAt(path: readonly string[], stamped: LiveNode): LiveNode[] | null {
    const { grafted, names, scopes } = this;
    if (!names.hasGlbBase) return foldOrWarn(grafted, stamped, scopes.content);
    const reached = deepestSeated(grafted, path);
    if (reached?.length !== path.length) return null;
    return foldOverride(grafted, stamped, scopes.content, reached.index);
  }

  /** A child below an object of the GLB, which the GLB root finds by the path it is spelt with here. */
  private leaveToGlb(stamped: LiveNode, parent: readonly string[], key: string | undefined): void {
    const instanceSubPath = parent.join('/');
    if (key) this.placements.set(key, joinPath(instanceSubPath, stamped.name));
    this.unseated.push({ ...stamped, instanceSubPath });
  }

  /** A child whose `parent=` walk failed, so `parent_id_path=` is next (packed_scene.cpp:161-163). */
  private seatUnwalked(
    child: LiveNode,
    stamped: LiveNode,
    segments: readonly string[] | null,
    key: string | undefined
  ): void {
    const { hasUnloadedBase, hasGlbBase } = this.names;
    const inside = segments?.[0] === OUTSIDE ? null : segments;
    const entered = hasUnloadedBase ? undefined : enteredThroughBase(child, this.names);
    if (entered?.status === 'waiting') this.unseated.push(stamped);
    else if (entered) this.seat(entered.child, key ?? joinPath(child.instanceSubPath!, child.name));
    else if (inside && hasGlbBase && mayNameGlbObject(this.grafted, inside))
      this.leaveToGlb(stamped, inside, key);
    else if (child.overridesExistingNode || hasUnloadedBase) {
      // The next collapse seats a child of a base still loading.
      if (child.overridesExistingNode) {
        warn(
          `[graftInstanceChildren] "${child.name}" targets "${child.instanceSubPath}", which the instanced scene does not contain — appending at its root`
        );
      }
      this.unseated.push(stamped);
    } else {
      this.escaped.push({
        child,
        scope: stamped.scope!,
        end: walkEnd(segments, child.instanceSubPath!, this.table),
      });
    }
  }
}

/**
 * The key a placement records `hostChild` under: its sub-path and its name, as authored, with the
 * segment of its content trail for a sub-path the trail finds. Undefined where the sub-path passes
 * through no `%Name` and no trail, as the path as written then needs no record.
 *
 * @canonical The key of a host child's placement, as `uniqueParentPlacements` keys it
 */
export function placementKey(hostChild: LiveNode): string | undefined {
  const { instanceSubPath, parentContentTrail, name } = hostChild;
  if (parentContentTrail !== undefined) return joinPath(contentTrailSegment(parentContentTrail), name);
  return instanceSubPath?.includes(UNIQUE_NODE_PREFIX) ? joinPath(instanceSubPath, name) : undefined;
}

/**
 * Where a host child that the instance could not seat goes on: the path that leaves the instance,
 * or null where its walk found nothing the scene above answers.
 */
function walkEnd(
  segments: readonly string[] | null,
  subPath: string,
  table: InstanceNameTable
): string | null {
  if (segments === null) return endAboveRoot(subPath, table.claimed);
  return segments[0] === OUTSIDE ? segments.join('/') : null;
}

/**
 * Copy `siblings` with `child` grafted at `segments`, or `null` when the path
 * names nothing. Only the nodes along the path are new objects. `siblingScope` is
 * the scope `siblings` resolve against unless a node carries its own.
 */
export function graftAt(
  siblings: readonly LiveNode[],
  segments: readonly string[],
  child: LiveNode,
  siblingScope: SceneScope
): LiveNode[] | null {
  const [head, ...rest] = segments;
  // An unmatched override remains visible but cannot be a parent (packed_scene.cpp:306-310).
  const index = siblings.findIndex((n) => n.name === head && !n.overridesExistingNode);
  return index === -1 ? null : graftBelow(siblings, index, rest, child, siblingScope);
}

/** {@link graftAt} at `rest` below the sibling at `index`. */
function graftBelow(
  siblings: readonly LiveNode[],
  index: number,
  rest: readonly string[],
  child: LiveNode,
  siblingScope: SceneScope
): LiveNode[] | null {
  const target = siblings[index]!;
  const targetScope = scopeOf(target, siblingScope);
  let replacement: LiveNode | null;

  if (target.instance) {
    // The path reaches another instance, whose sub-scene is not merged yet. Re-anchor
    // here with the remaining path, or as a direct child where none remains: when that
    // node collapses, it runs this same graft and resolves the rest.
    replacement = { ...target, children: [...target.children, reanchored(child, rest)] };
  } else if (rest.length > 0) {
    const deeper = graftAt(target.children, rest, child, targetScope);
    replacement = deeper ? { ...target, children: deeper } : null;
  } else {
    replacement = { ...target, children: attach(target.children, child, targetScope) };
  }
  if (!replacement) return null;

  const copy = [...siblings];
  copy[index] = replacement;
  return copy;
}

/** `child` with `rest` as its sub-path below the instance it re-anchors at, or none when `rest` is empty. */
function reanchored(child: LiveNode, rest: readonly string[]): LiveNode {
  const { instanceSubPath: _authored, ...direct } = child;
  if (rest.length === 0) return direct;
  return { ...direct, instanceSubPath: rest.join('/'), reanchoredFrom: hostChildOf(child) };
}

/**
 * `siblings` with `child` attached as a new node, or with an override folded onto
 * the node already there. Appending an override would leave two nodes of one name
 * where Godot has one, with the properties on a duplicate nothing references.
 */
function attach(siblings: readonly LiveNode[], child: LiveNode, siblingScope: SceneScope): LiveNode[] {
  const folded = child.overridesExistingNode ? foldOrWarn(siblings, child, siblingScope) : null;
  return folded ?? addAtIndex(siblings, child);
}

/**
 * {@link foldOverride}, warning when no sibling has the override's name. The caller
 * then adds the override as a node: visible beats silently dropped.
 */
function foldOrWarn(
  siblings: readonly LiveNode[],
  override: LiveNode,
  siblingScope: SceneScope
): LiveNode[] | null {
  const index = siblings.findIndex(({ name }) => name === override.name);
  if (index !== -1) return foldOverride(siblings, override, siblingScope, index);
  warn(
    `[graftInstanceChildren] override "${override.name}" matches no node inside the instanced scene — adding it instead`
  );
  return null;
}

/** `siblings` with `override` folded onto the one at `index`. A reference keeps the scope that wrote it. */
function foldOverride(
  siblings: readonly LiveNode[],
  override: LiveNode,
  siblingScope: SceneScope,
  index: number
): LiveNode[] {
  const existing = siblings[index]!;
  const existingScope = scopeOf(existing, siblingScope);
  const overrideScope = scopeOf(override, existingScope);
  const { raw, scope } = rehomeOverride(override.rawProperties, overrideScope, existingScope);
  const layered =
    Object.keys(raw).length === 0
      ? existing
      : {
          ...existing,
          ...layerRawOverride(existing, existing, raw),
          ...(existing.instance
            ? {
                instancePropertyLayers: [
                  ...(existing.instancePropertyLayers ?? [existing.rawProperties]),
                  raw,
                ],
              }
            : {}),
        };
  const children = attachAll(layered.children, override.children, overrideScope, scope);
  const copy = [...siblings];
  copy[index] = scope === siblingScope ? { ...layered, children } : { ...layered, children, scope };
  return copy;
}

/** Only trail seats and malformed overrides below plain nodes can still carry children. */
function attachAll(
  siblings: readonly LiveNode[],
  children: readonly LiveNode[],
  childScope: SceneScope,
  siblingScope: SceneScope
): LiveNode[] {
  let attached = [...siblings];
  for (const child of children) {
    attached = attach(attached, withFallbackScope(child, childScope), siblingScope);
  }
  return attached;
}
