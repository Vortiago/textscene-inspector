import type * as THREE from 'three';
import type {
  SceneScope,
  TscnNode,
  TscnExternalResource,
  TscnInternalResource,
  TscnScene,
} from '../parser/types.js';
import { isDirectChild } from '../resources/childSeat.js';
import { addAtIndex } from '../godot/scene/siblingIndex.js';
import { liveInstancePath, scopeOf, withFallbackScope, type LiveNode } from '../resources/liveNode.js';
import { mergeInstanceRoot } from '../resources/mergeInstanceRoot.js';
import { failedGlbRoot, glbRootAt, synthesiseGLBScene } from '../resources/glbRoot.js';
import { isGltfPath } from '../godot/import/gltf.js';
import { followTrailIn } from '../resources/sceneTrail.js';
import type { TrailWalk } from '../godot/scene/packedScene.js';
import type { ProjectTreeSettings } from '../parser/projectSettingsParser.js';
import { mayHandBack, seatInFile, type CollapseInstance } from '../resources/seatEscaped.js';
import { withRootFallbacksDecided } from '../resources/ownerHandOff.js';
import { cachedUniqueNamesBelowRoot } from '../utils/uniqueNames.js';
// Re-exported here, where every walker already reaches for it.
export type { SceneScope };
import {
  glbSceneRootChildren,
  withImportedPlacement,
  withImportedVisibility,
} from './internal/glb-scene-root/importedNodes.js';
import { splitAttachedChildren } from './internal/glb-scene-root/glbNodeOverrides.js';
import { firstWith } from '../utils/keyedLookup.js';
import { joinPath, parentPathOf } from '../utils/nodePath.js';
import { nodePathNames } from '../godot/string/nodePath.js';
import { sameElements } from '../utils/sameElements.js';
import { perObject } from '@textscene/utils/perObject';
import { NOTHING_CACHED, answeredOnce, keptWhileAnswered, type CacheSource } from './cacheSources.js';
import type { FileSource } from '../resources/reading/snapshot.js';
import type { ControlLocalTransforms } from './contexts/YSortContext.js';
import type { TileSetModel } from '../resources/tileset/types.js';
import { nodeReference, snapshotOver, type ScopedReference } from '../resources/reading';
import { TILE_SET } from '../resources/tileset/kind.js';
import { isCanvasItem } from './canvasItemClass.js';
import { paintRoomOf } from './canvasItemPass/paintRoom.js';
import type { SceneTileCell } from '../resources/tileset/sceneTileCells.js';
import {
  placedSceneTileRoot,
  sceneTileLayerCells,
  sceneTilesOf,
  type JudgedRoot,
  type SceneTileRoot,
} from './liveSceneTiles.js';

/**
 * Read surface for the loader's PackedScene cache. `undefined` means never
 * requested, `null` means failed, and a value is the loaded scene with the pools
 * the cache holds. The pools are optional, unlike on {@link SceneScope}: an
 * absent pool means "this cache does not know", and the walk reads it as empty.
 */
export interface CachedSceneSource {
  getCached: (path: string) => LoadedScene | null | undefined;
}

type LoadedScene = Partial<SceneScope> &
  Pick<TscnScene, 'refusesToInstantiate' | 'editableInstances'> & { nodes: readonly TscnNode[] };

type CachedScene = NonNullable<ReturnType<CachedSceneSource['getCached']>>;

/** Read surface for the loader's GLB cache, so the walk can descend into a GLB's internals. */
export interface CachedGlbSource {
  getCached: (path: string) => THREE.Object3D | null | undefined;
}

/**
 * One context is one snapshot of the loader's caches: the walks over it read each scene path from
 * `sceneCache` once. A caller whose cache changes builds a new context.
 */
export interface LiveTreeContext {
  /** The root scene's ExtResources, which its top-level instance refs resolve against. */
  externalResources: readonly TscnExternalResource[];
  /** The root scene's SubResources, which an instance's own overrides name. */
  internalResources: readonly TscnInternalResource[];
  sceneCache: CachedSceneSource;
  glbCache?: CachedGlbSource;
  /**
   * The parsed resource files the tree reads: a tile layer's TileSet. Its host requests each file a
   * read names. Absent reads every file as loading.
   */
  parsedFiles?: FileSource;
  tileSets?: CacheSource<TileSetModel, ScopedReference>;
  /**
   * `Control::get_transform()` of each Control the Control walk has solved, by live path. Absent
   * before the walk has run, and where no walk exists: a pass then composes a Control from its
   * offsets alone (`globalTransform2D.ts`).
   */
  controlTransforms?: ControlLocalTransforms;
  /**
   * What the tree reads of its project: the physics clock that paces a relay cycle
   * (`remoteTransforms.ts`), and whether the root window embeds its windows (`windowEmbedder.ts`).
   * Required, so every builder of a context reads the project and no tree takes a default.
   */
  project: ProjectTreeSettings;
}

/** What a builder of a context reads beside the root scene's pools. */
export type LiveTreeSources = Pick<LiveTreeContext, 'sceneCache' | 'project'>;

/** The scene cache of `ctx` as the walks over it read it: each path asked of the loader once. */
const snapshotScenes = perObject((ctx: LiveTreeContext): CachedSceneSource => answeredOnce(ctx.sceneCache));

/**
 * An inherited root composes over its base before host settings land (packed_scene.cpp:227-231).
 * @param scope The enclosing scenes also bound the chain so a cycle stops.
 * @returns The merged .tscn root, a GLB root with the host children, or the host for a .tscn that is unavailable or refused.
 */
function collapseLiveNode(node: LiveNode, scope: SceneScope, sceneCache: CachedSceneSource): LiveNode {
  const own = scopeOf(node, scope);
  const lookup = lookupInstance(node, own, sceneCache);
  return collapseInstance(node, own, lookup, isRefusedInstance(lookup, own, sceneCache), sceneCache);
}

/** The collapse of `node` over the scene it instances, unchanged where there is none or Godot refuses it. */
function collapseInstance(
  node: LiveNode,
  own: SceneScope,
  { scenePath, cached }: InstanceLookup,
  isRefused: boolean,
  sceneCache: CachedSceneSource
): LiveNode {
  // The path alone says what the root is, so a GLB that still loads or failed to load has its class.
  if (scenePath && isGltfPath(scenePath)) {
    const root = glbRootAt(node, scenePath);
    return cached === null ? failedGlbRoot(root) : root;
  }
  if (!scenePath || !cached || isRefused) return node;
  return collapseOver(node, own, scenePath, cached, sceneCache);
}

/**
 * The `res://` path of the scene `node` instances where its scope is `own` ({@link scopeOf}), or null where it
 * instances none or a scene that already encloses it. Godot never loads a cyclic instance, so
 * nothing of it is below the node.
 */
function loadableScenePath(node: LiveNode, own: SceneScope): string | null {
  const scenePath = liveInstancePath(node, own);
  const enclosingScenePaths = own.instancedScenePaths ?? [];
  return scenePath && !enclosingScenePaths.includes(scenePath) ? scenePath : null;
}

/** What the cache answers for the scene `node` instances: null is a failed load, undefined is no answer yet. */
interface InstanceLookup {
  scenePath: string | null;
  cached: CachedScene | null | undefined;
}

function lookupInstance(node: LiveNode, own: SceneScope, sceneCache: CachedSceneSource): InstanceLookup {
  const scenePath = loadableScenePath(node, own);
  return { scenePath, cached: scenePath ? sceneCache.getCached(scenePath) : undefined };
}

/** Whether Godot refuses to instantiate the scene a lookup found, which makes the instance a failed load. */
function isRefusedInstance(
  { scenePath, cached }: InstanceLookup,
  own: SceneScope,
  sceneCache: CachedSceneSource
): boolean {
  return !!scenePath && !!cached && isRefusedScene(cached, scenePath, own, sceneCache);
}

/**
 * Whether Godot refuses to instantiate `cached`: the parse says so, or its root inherits a base
 * that Godot refuses (`packed_scene.cpp:227-232`), or one of its nodes instances a scene that Godot
 * refuses (`:262-265`). `outer` is the scope that instances `cached`, whose enclosing scenes the walk
 * extends, so a scene that instances itself ends it.
 */
function isRefusedScene(
  cached: CachedScene,
  scenePath: string,
  outer: SceneScope,
  sceneCache: CachedSceneSource
): boolean {
  if (cached.refusesToInstantiate) return true;
  const chain = [...(outer.instancedScenePaths ?? []), scenePath];
  return refusals(cached, chain, { scenes: sceneCache }, ({ scenes }) =>
    holdsRefusedInstance(cached, chain, scenes)
  );
}

/** Whether a node of `cached`, its root included, is an instance of a scene that Godot refuses. */
function holdsRefusedInstance(
  cached: CachedScene,
  chain: readonly string[],
  scenes: CachedSceneSource
): boolean {
  const content = contentScopeOf(cached, chain);
  const isRefusedAt = (node: TscnNode): boolean => {
    const own = scopeOf(node, content);
    return (
      isRefusedInstance(lookupInstance(node, own, scenes), own, scenes) || node.children.some(isRefusedAt)
    );
  };
  return cached.nodes.some(isRefusedAt);
}

/** The collapse of `node` over `cached`, the scene at `scenePath` that the caller read once. */
function collapseOver(
  node: LiveNode,
  outer: SceneScope,
  scenePath: string,
  cached: CachedScene,
  sceneCache: CachedSceneSource
): LiveNode {
  const content = contentScopeOf(cached, [...(outer.instancedScenePaths ?? []), scenePath]);
  const composed = composedSubScene(cached, content, sceneCache);
  // A composed root's nodes resolve in its base's scope, which its own `scope` carries.
  const rootContent = composed.nodes.length === 1 ? scopeOf(composed.nodes[0]!, content) : content;
  const cache = { collapse: collapserOver(sceneCache), followTrail: followTrailIn(cached, sceneCache) };
  return mergeInstanceRoot(node, composed, { outer, content: rootContent }, cache) ?? node;
}

/**
 * `collapseLiveNode` over `sceneCache`, as the seating takes it. It keeps each collapse, as an
 * owner hand-off asks the instance that hands it off before the frame seats that instance.
 */
function collapserOver(sceneCache: CachedSceneSource): CollapseInstance {
  const collapsedIn = perObject((node: LiveNode) =>
    perObject((scope: SceneScope) => collapseLiveNode(node, scope, sceneCache))
  );
  return (node, scope) => collapsedIn(node)(scope);
}

/**
 * The sources that ask about one scene in one chain at once: the loader's cache, and the
 * single-path source of a tree row. Two keep each from replacing the other's composition.
 */
const COMPOSITIONS_PER_CHAIN = 2;

/**
 * Written only by {@link isRefusedScene}, keyed by the cached scene object and the chain of scenes
 * that encloses it, since the cycle check reads the chain. An answer stays valid while the cache
 * answers what the walk read.
 */
const refusals = keptWhileAnswered<CachedScene, readonly string[], { scenes: CachedSceneSource }, boolean>({
  sameVariant: sameElements,
  perVariant: COMPOSITIONS_PER_CHAIN,
});

/**
 * Written only by {@link composedSubScene}, keyed by the cached scene object. A scene composes once
 * for each chain of scenes that encloses it, since the cyclic-instancing check reads that chain.
 */
const compositions = keptWhileAnswered<
  CachedScene,
  readonly string[],
  { scenes: CachedSceneSource },
  { nodes: readonly LiveNode[] }
>({ sameVariant: sameElements, perVariant: COMPOSITIONS_PER_CHAIN });

/**
 * A loaded sub-scene as it instantiates by itself: its sole root collapsed over the base it
 * inherits, with the children its own instances handed back seated, or the scene as cached where
 * nothing changes. A composition is reused while the cache still answers what it read, so every
 * instance shares one `%Name` table. The source may be the loader's live cache, which changes in place.
 */
function composedSubScene(
  cached: CachedScene,
  content: SceneScope,
  sceneCache: CachedSceneSource
): { nodes: readonly LiveNode[] } {
  const root = cached.nodes[0];
  if (cached.nodes.length !== 1 || !root || !(root.instance || mayHandBack(root))) return cached;
  // The recording source also sees the reads of a base's own composition, so a change of any base ends this entry.
  return compositions(cached, content.instancedScenePaths ?? [], { scenes: sceneCache }, ({ scenes }) =>
    composedOverBases(cached, root, content, scenes)
  );
}

/** `cached` with its sole `root` collapsed over its bases and seated, or the same scene where nothing changes. */
function composedOverBases(
  cached: CachedScene,
  root: LiveNode,
  content: SceneScope,
  sceneCache: CachedSceneSource
): { nodes: readonly LiveNode[] } {
  const collapsed = withFileNames(collapseLiveNode(root, content, sceneCache), cached.nodes);
  const [seated] = seatedFile([collapsed], content, sceneCache, cached.nodes);
  return seated === root ? cached : { nodes: [seated!] };
}

/** A GLB root with the `%Name` table of the file that inherits the GLB, as the GLB brings none of its own. */
function withFileNames(root: LiveNode, seating: readonly LiveNode[]): LiveNode {
  if (root.glbPath === undefined || root.uniqueNames) return root;
  return { ...root, uniqueNames: { paths: () => cachedUniqueNamesBelowRoot(seating) } };
}

/**
 * The nodes of one file with the children their instances handed back seated where the file's own
 * walk puts them. The same array where no instance hands one back.
 *
 * @param authored the file's nodes, collapsed over the base an inherited root names
 * @param scope the scope the file's nodes resolve against
 * @param seating the nodes as the parse seated them, whose `%Name` claims the file answers a walk with
 */
function seatedFile(
  authored: readonly LiveNode[],
  scope: SceneScope,
  sceneCache: CachedSceneSource,
  seating: readonly LiveNode[]
): readonly LiveNode[] {
  const first = authored[0];
  if (authored.length !== 1 || !first || !(mayHandBack(first) || first.escaped)) return authored;
  const collapse = collapserOver(sceneCache);
  // Only a root that inherits no base claims for a root fallback, and such a root does not collapse.
  const roots = first === seating[0] ? withRootFallbacksDecided(seating, scope, collapse) : authored;
  const root = roots[0]!;
  // A root that inherits a base, not merged over it yet, hands back through its collapse.
  const isUnmerged = root.instance !== undefined && root.uniqueNames === undefined;
  const handedBack = (isUnmerged ? collapse(root, scope) : root).escaped ?? [];
  const table = root.uniqueNames;
  const seated = seatInFile(
    {
      root,
      scope: scopeOf(root, scope),
      claimed: (key) => (table ? table.paths() : cachedUniqueNamesBelowRoot(seating)).get(key),
      handedBack,
    },
    collapse
  );
  return seated === root ? roots : [seated];
}

/**
 * The scope a loaded sub-scene's own nodes resolve against. An absent pool reads
 * as empty, never as the caller's: these ids belong to the sub-scene's file.
 */
function contentScopeOf(cached: Partial<SceneScope>, instancedScenePaths: readonly string[]): SceneScope {
  return {
    externalResources: cached.externalResources ?? [],
    internalResources: cached.internalResources ?? [],
    instancedScenePaths,
  };
}

/**
 * The root {@link SceneScope} for a path or tree walk: the root scene's own pools. A copy, not
 * the context itself, so no scope a node keeps holds the loader's caches.
 */
export function rootScope(ctx: LiveTreeContext): SceneScope {
  return { externalResources: ctx.externalResources, internalResources: ctx.internalResources };
}

/** Imported children use `merged` inside an instance and `glb` in a standalone model. */
export interface LiveChildGroup {
  glb?: THREE.Object3D;
  origin: 'front' | 'merged' | 'inline' | 'glb' | 'tiles';
  children: readonly LiveNode[];
  /** Both pools this group's children resolve their own refs against, as a {@link SceneScope}. */
  scope: SceneScope;
}

function inlineGroup(children: readonly TscnNode[], scope: SceneScope): LiveChildGroup {
  return { origin: 'inline', children, scope };
}

/** The loaded object of the GLB that `node` instances, or undefined before it loads. */
function loadedGlbOf(node: LiveNode, glbCache: CachedGlbSource): THREE.Object3D | null | undefined {
  return node.glbPath && !node.isFailedGlb ? glbCache.getCached(node.glbPath) : undefined;
}

function liveChildGroups(
  node: LiveNode,
  scope: SceneScope,
  merged: boolean,
  glb: THREE.Object3D | null | undefined
): LiveChildGroup[] {
  if (glb) return glbInstanceGroups(glb, node.children, scope, merged ? 'merged' : 'glb');
  const children = node.glbPath ? childrenWithoutGlb(node.children) : node.children;
  // A .tscn graft always carries its name table, even while its inherited GLB has no object.
  if (merged && node.uniqueNames) return [{ origin: 'merged', children, scope }];
  return [inlineGroup(children, scope)];
}

/** The children of a GLB root that has no object: each at its `index=`, then those that wait for one. */
function childrenWithoutGlb(children: readonly LiveNode[]): readonly LiveNode[] {
  if (children.every(({ index }) => index === undefined)) return children;
  return [
    ...addAtIndex([], ...children.filter(isDirectChild)),
    ...children.filter((child) => !isDirectChild(child)),
  ];
}

/**
 * The groups of a node that instances a lone GLB: the GLB's objects, with the host's typed children
 * below the GLB nodes their parent paths name, and the host's other children after them, or at the
 * `index=` they state. Each typed child takes the host's scope when it carries none, since the GLB
 * scene's pools are not the ones it was authored against.
 */
function glbInstanceGroups(
  object: THREE.Object3D,
  hostChildren: LiveNode[],
  hostScope: SceneScope,
  imported: 'glb' | 'merged'
): LiveChildGroup[] {
  const { attached, rest, overrides } = splitAttachedChildren(object, hostChildren);
  const stamped = attached.map((child) => withFallbackScope(child, hostScope));
  const ordered = glbSceneRootChildren(object, { overrides, attached: stamped, rest }, hostScope);
  if (rest.length === 0) return [{ origin: imported, glb: object, children: ordered, scope: hostScope }];
  const hostOwn = new Set<TscnNode>(rest);
  const runs: { origin: 'glb' | 'merged' | 'inline'; children: TscnNode[] }[] = [];
  for (const child of ordered) {
    const origin = hostOwn.has(child) ? 'inline' : imported;
    if (runs.at(-1)?.origin === origin) runs.at(-1)!.children.push(child);
    else runs.push({ origin, children: [child] });
  }
  return runs.map((run) => ({ ...run, glb: object, scope: hostScope }));
}

/**
 * One step of the live tree. A reader takes all three parts from here: the raw node and the
 * scope of the group it sits in are the wrong ones for an instance root and for a grafted node.
 */
export interface LiveStep {
  /** The node as the tree and viewport show it: collapsed into its sub-scene root where it instances one. */
  readonly node: LiveNode;
  /** Whether `node` is the sub-scene root the instance collapsed into, rather than the node as authored. */
  readonly isMerged: boolean;
  /**
   * The `res://` path of the scene the node as authored instances, resolved in its authored scope, or
   * null. It is neither `instanceSubPath`, a node path inside the instance, nor
   * `SceneScope.instancedScenePaths`, the chain of scenes that enclose the node.
   */
  readonly instancePath: string | null;
  /** A .tscn supplies its own resource pools. A GLB keeps the pool of its host heading. */
  readonly scope: SceneScope;
  /** The `[editable]` paths of the scene the node instances. */
  readonly editableInstances: readonly string[] | undefined;
  /** Whether the node instances a scene that Godot refuses to instantiate, which draws as a failed load. */
  readonly isRefusedInstance: boolean;
  /** Whether the loader failed to load the scene the node instances, as opposed to not having loaded it yet. */
  readonly isFailedInstance: boolean;
  /** What is below the node, in the order the tree shows it. */
  readonly groups: readonly LiveChildGroup[];
  /** For a tile layer: the scene tiles the editor marks with a disc, which add no child. */
  readonly placeholderTiles?: readonly SceneTileCell[];
}

/**
 * The step for `node` where it sits in a group of scope `groupScope`. An instance merges once
 * here, so no reader merges a second time. Readers take it through {@link LiveTree.stepOf}, which
 * keeps it.
 */
function liveStep(node: LiveNode, groupScope: SceneScope, sources: TreeSources): LiveStep {
  const { scenes: sceneCache, glbs: glbCache } = sources;
  const instancePath = liveInstancePath(node, groupScope);
  const own = scopeOf(node, groupScope);
  const lookup = lookupInstance(node, own, sceneCache);
  const isRefused = isRefusedInstance(lookup, own, sceneCache);
  const merged = collapseInstance(node, own, lookup, isRefused, sceneCache);
  const instanced = merged !== node && node.sceneTile ? placedSceneTileRoot(merged, node.sceneTile) : merged;
  const glb = loadedGlbOf(instanced, glbCache);
  const root = glb ? withImportedVisibility(withImportedPlacement(instanced, glb), glb) : instanced;
  const scope = scopeOf(root, own);
  return withSceneTiles(
    withFrontChildren({
      node: root,
      isMerged: merged !== node,
      instancePath,
      scope,
      editableInstances: lookup.cached?.editableInstances,
      isRefusedInstance: isRefused,
      isFailedInstance: lookup.scenePath !== null && lookup.cached === null,
      groups: liveChildGroups(root, scope, merged !== node, glb),
    }),
    sources
  );
}

/**
 * `step` with the internal front children its node type registers (`PaintRoom.frontChildren`) as a
 * `front` group before the others, as `INTERNAL_MODE_FRONT` places them (`node.h:585-600`).
 */
function withFrontChildren(step: LiveStep): LiveStep {
  const children = paintRoomOf(step.node.type).frontChildren?.(step.node) ?? [];
  if (children.length === 0) return step;
  const group: LiveChildGroup = { origin: 'front', children, scope: step.scope };
  return { ...step, groups: [group, ...step.groups] };
}

/**
 * `step` with the scene tiles of its tile layer as a `tiles` group after the others, as
 * `add_child` appends them (`tile_map_layer.cpp:1646-1651`). A TileSet still loading adds none yet.
 */
function withSceneTiles(step: LiveStep, sources: TreeSources): LiveStep {
  const cells = sceneTileLayerCells(step.node);
  if (!cells?.length) return step;
  const tileSetRef = (step.node.properties as { tile_set?: string }).tile_set;
  const reference = tileSetReferences(step.scope.internalResources)(step.scope.externalResources)(tileSetRef);
  const tileSet = sources.tileSets.getCached(reference);
  if (!tileSet) return step;
  const rootOf = (instance: LiveNode): JudgedRoot => {
    const judged = liveStep(instance, step.scope, sources);
    return { root: sceneTileRoot(judged), rootNode: judged.isMerged ? judged.node : null };
  };
  const tiles = sceneTilesOf(tileSet, cells, step.scope, rootOf);
  const group: LiveChildGroup = { origin: 'tiles', children: tiles.children, scope: step.scope };
  return { ...step, groups: [...step.groups, group], placeholderTiles: tiles.placeholderTiles };
}

const tileSetReferences = perObject((internalResources: SceneScope['internalResources']) =>
  perObject((externalResources: SceneScope['externalResources']) => {
    const scope = { internalResources, externalResources };
    const references = new Map<string | undefined, ScopedReference>();
    return (ref: string | undefined) => {
      let reference = references.get(ref);
      if (!reference) references.set(ref, (reference = nodeReference(ref, scope)));
      return reference;
    };
  })
);

/** What the step of a tile's instance says of its scene. A GLB root is a Node3D, so no CanvasItem. */
function sceneTileRoot(step: LiveStep): SceneTileRoot {
  if (step.isFailedInstance) return 'failed';
  if (step.isRefusedInstance) return 'refused';
  if (step.isMerged) return isCanvasItem(step.node) ? 'canvas-item' : 'no-canvas-item';
  return 'pending';
}

/** Whether `group` holds GLB objects or scene tiles, which draw after the node's authored children. */
export function isInjected(group: LiveChildGroup): boolean {
  return (group.glb !== undefined && group.origin !== 'inline') || group.origin === 'tiles';
}

/** @canonical Identify scene-authored children among the live child groups */
export function isAuthored(group: LiveChildGroup): boolean {
  return group.origin !== 'front' && !isInjected(group);
}

const childNamed = firstWith((child: LiveNode) => child.name);

/** The first child called `name` across `groups`, as a path walk descends, with the group it sits in. */
function liveChildNamed(
  groups: readonly LiveChildGroup[],
  name: string
): { raw: LiveNode; group: LiveChildGroup } | undefined {
  for (const group of groups) {
    const raw = childNamed(group.children, name);
    if (raw) return { raw, group };
  }
  return undefined;
}

/**
 * One link of the resolved chain: the collapsed node at a path segment and the
 * raw node it came from. The raw node's `instance` is the originating instance
 * that the tree's 📦 badge reads. The collapsed node's `instance` is the
 * sub-scene root's own.
 */
interface LiveChainLink {
  raw: LiveNode;
  collapsed: LiveNode;
}

/**
 * The walk {@link liveNodeChain} and {@link resolveLiveEntry} share: descend a
 * path, collapsing each segment, or `null` if any is unresolvable. The groups
 * stay apart rather than one flat list, so the matched node descends in its own
 * group's scope.
 */
function liveChainLinks(
  path: string,
  roots: readonly TscnNode[],
  ctx: LiveTreeContext
): LiveChainLink[] | null {
  const segments = nodePathNames(path);
  if (segments.length === 0) return null;

  const tree = liveTreeOf(roots, ctx);
  const links: LiveChainLink[] = [];
  let livePath = '';
  for (const segment of segments) {
    livePath = joinPath(livePath, segment);
    const link = tree.at(livePath);
    if (!link) return null;
    links.push({ raw: link.raw, collapsed: link.step.node });
  }

  return links;
}

/** A node of the live tree as authored, with its step, its full path and the group it sits in. */
export interface LiveLink {
  readonly raw: LiveNode;
  readonly step: LiveStep;
  readonly path: string;
  /** The group `raw` sits in, whose scope `raw`'s own refs fall back to. */
  readonly group: LiveChildGroup;
}

/** `scenes`, answering for a GLB that still loads or failed to load with the scene its path gives. */
const withGlbScenes = (scenes: CachedSceneSource): CacheSource<LoadedScene> => ({
  getCached: (path) => {
    const scene = scenes.getCached(path);
    return !scene && isGltfPath(path) ? synthesiseGLBScene(path) : scene;
  },
});

/**
 * The live tree over one cache snapshot, each node's step taken once however many paths pass
 * through it. Every question over one context gets the tree {@link liveTreeOf} returns.
 *
 * @canonical A walk of the Live scene tree
 *   Fold it with `LiveTree.fold`, read one path with `LiveTree.at`, and one step with `LiveTree.stepOf`.
 */
export class LiveTree {
  /** The groups a walk starts from: the outer roots, in the root scene's scope. */
  readonly rootGroups: readonly LiveChildGroup[];
  /**
   * `roots` with the headings their instances hand back seated where the file's walk puts them. The
   * rows and the viewport draw from these, since each instance they enter collapses on its own.
   */
  readonly seatedRoots: readonly TscnNode[];
  /** Written only by `at`. A null marks a path the loaded tree does not contain. */
  private readonly links = new Map<string, LiveLink | null>();
  private readonly scenes: CachedSceneSource;
  /** `scenes`, with the scene of each GLB, whose path alone gives the owner of a node below it. */
  private readonly ownerScenes: CacheSource<LoadedScene>;
  private readonly sources: TreeSources;

  constructor(
    readonly roots: readonly TscnNode[],
    readonly ctx: LiveTreeContext
  ) {
    this.scenes = snapshotScenes(ctx);
    this.sources = {
      scenes: this.scenes,
      glbs: ctx.glbCache ?? NOTHING_CACHED,
      tileSets: ctx.tileSets ?? {
        getCached: (ref) => snapshotOver(ctx.parsedFiles ?? NOTHING_CACHED).read(ref, TILE_SET).value,
      },
    };
    this.ownerScenes = answeredOnce(withGlbScenes(this.scenes));
    const scope = rootScope(ctx);
    this.seatedRoots = seatedFile(roots, scope, this.scenes, roots);
    this.rootGroups = [inlineGroup(this.seatedRoots, scope)];
  }

  /** The root nodes of the scene at `scenePath`, undefined while it is not loaded. A GLB needs no load. */
  sceneNodes(scenePath: string): readonly TscnNode[] | undefined {
    return this.ownerScenes.getCached(scenePath)?.nodes;
  }

  /** The `[editable]` paths of the loaded scene at `scenePath`, none while it is not loaded. */
  sceneEditablePaths(scenePath: string): readonly string[] {
    return this.ownerScenes.getCached(scenePath)?.editableInstances ?? [];
  }

  /** Follows `trail` in the scene at `scenePath`. It waits for a `.tscn` to load. A GLB holds no ids. */
  followTrail(scenePath: string, trail: readonly number[]): TrailWalk {
    const scene = this.ownerScenes.getCached(scenePath);
    return scene
      ? followTrailIn(scene, this.scenes)(trail)
      : { status: scene === null ? 'missing' : 'pending' };
  }

  /** The node at the live path `path`, or null where the loaded tree stops. */
  at(path: string): LiveLink | null {
    const cached = this.links.get(path);
    if (cached !== undefined) return cached;
    const slash = path.lastIndexOf('/');
    const parentGroups = slash < 0 ? this.rootGroups : this.at(path.slice(0, slash))?.step.groups;
    const found = parentGroups && liveChildNamed(parentGroups, path.slice(slash + 1));
    const link = found ? this.linkTo(found.raw, found.group, path) : null;
    this.links.set(path, link);
    return link;
  }

  /** The link for `raw` where it sits in `group` at `path`. */
  private linkTo(raw: LiveNode, group: LiveChildGroup, path: string): LiveLink {
    return { raw, step: this.stepOf(raw, group.scope), path, group };
  }

  /**
   * The step for `node` where it sits in `scope`, taken once. A node is found by itself and its
   * scope, never by its path: two siblings may share a name, and a sub-scene's nodes sit at
   * every instance of it. A tree over a later snapshot gives the same step while every answer the
   * step read is unchanged.
   */
  stepOf(node: LiveNode, scope: SceneScope): LiveStep {
    return stepsByNode(node, scopeOf(node, scope), this.sources, (recording) =>
      liveStep(node, scope, recording)
    );
  }

  /**
   * Depth-first fold of the tree. `visit` gets each node with what its parent passed down, and a
   * `descend` that folds the node's children, in group order, with what this node passes down. A
   * visit that never calls `descend` prunes the children. The results come back in order.
   * It starts at the roots unless given the link of a node, so a fold of its subtree reads the
   * steps the other walks of this tree took.
   */
  fold<Inherited, Result>(
    inherited: Inherited,
    visit: FoldVisit<Inherited, Result>,
    from?: LiveLink
  ): Result[] {
    const results: Result[] = [];
    for (const group of from ? from.step.groups : this.rootGroups) {
      for (const raw of group.children) {
        const link = this.linkTo(raw, group, joinPath(from?.path ?? '', raw.name));
        const descend = (passedDown: Inherited): Result[] => this.fold(passedDown, visit, link);
        results.push(visit(link, inherited, descend));
      }
    }
    return results;
  }
}

/**
 * @canonical The GLB root above a node of an import, or the node itself where no import builds it
 */
export function headedLinkOf(tree: LiveTree, link: LiveLink): LiveLink {
  let headed = link;
  while (headed.raw.importedAs) headed = tree.at(parentPathOf(headed.path)!)!;
  return headed;
}

/**
 * Written only by {@link LiveTree.stepOf}: the steps of a node under each scope it was asked in.
 * They outlive the tree that took them, since a load that a step did not read leaves it as it is.
 * A sub-scene's node is asked under each chain of scenes that encloses it, so a node keeps every
 * scope it was asked in: an evicting limit would take the step again at each load. The scopes are
 * the scenes' own and finite, and the entries clear when nothing holds the node any more.
 */
const stepsByNode = keptWhileAnswered<LiveNode, SceneScope, TreeSources, LiveStep>({
  sameVariant: sameScope,
  // Layout walks omit the GLB cache. Retain both answers so they never evict the renderer’s loaded step.
  perVariant: 2,
});

/** The loader's caches a step reads: the scenes it merges, the GLBs it mounts, and a tile layer's TileSet files. */
type TreeSources = {
  scenes: CachedSceneSource;
  glbs: CachedGlbSource;
  tileSets: CacheSource<TileSetModel, ScopedReference>;
};

/** What a fold of the live tree does at each node. */
type FoldVisit<Inherited, Result> = (
  link: LiveLink,
  inherited: Inherited,
  descend: (passedDown: Inherited) => Result[]
) => Result;

const NO_PATHS: readonly string[] = [];

function sameScope(a: SceneScope, b: SceneScope): boolean {
  return (
    a === b ||
    (a.externalResources === b.externalResources &&
      a.internalResources === b.internalResources &&
      sameElements(a.instancedScenePaths ?? NO_PATHS, b.instancedScenePaths ?? NO_PATHS))
  );
}

/**
 * Written only by {@link liveTreeOf}: one tree for each context and roots. A tree clears when
 * nothing holds its context or its roots any more.
 */
const liveTreesOver = perObject((ctx: LiveTreeContext) =>
  perObject((roots: readonly TscnNode[]) => new LiveTree(roots, ctx))
);

/** The live tree every question over `ctx` shares, so a node collapses once for all of them. */
export function liveTreeOf(roots: readonly TscnNode[], ctx: LiveTreeContext): LiveTree {
  return liveTreesOver(ctx)(roots);
}

/**
 * The collapsed nodes from the root down to the path's target, or `null` if any
 * segment is unresolvable. Each element is collapsed, so an ancestor-transform
 * walk such as `node2dWorldPosition` sees an instance's merged properties.
 */
export function liveNodeChain(
  path: string,
  roots: readonly TscnNode[],
  ctx: LiveTreeContext
): LiveNode[] | null {
  const links = liveChainLinks(path, roots, ctx);
  return links ? links.map((l) => l.collapsed) : null;
}

export interface ResolvedLiveNode {
  /** The collapsed node, the identity the tree and viewport render. */
  node: LiveNode;
  /** The authored ref survives even when the collapse consumes it. */
  instanceRef: string | undefined;
}

/**
 * The collapsed node at a path with its originating instance ref, or `null` if
 * any segment is unresolvable. A single-root sub-scene collapses into its
 * instance node (ADR-0013), so the root's own name is not a path segment.
 */
export function resolveLiveEntry(
  path: string,
  roots: readonly TscnNode[],
  ctx: LiveTreeContext
): ResolvedLiveNode | null {
  const links = liveChainLinks(path, roots, ctx);
  if (!links || links.length === 0) return null;
  const last = links[links.length - 1]!;
  return { node: last.collapsed, instanceRef: last.raw.instance };
}
