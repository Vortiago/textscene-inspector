/** Builds and reads the live scene tree, for tests over a main scene and the scenes it instances. */
import type { LiveNode } from '../resources/liveNode';
import type * as THREE from 'three';
import { LOAD_OUTCOMES } from '../resources/fileKinds.js';
import { TscnParser } from '../parser/TscnParser';
import { parseTresFile } from '../parser/parsedResource';
import type { TscnNode, TscnScene } from '../parser/types';
import {
  LiveTree,
  liveTreeOf,
  resolveLiveEntry,
  type CachedGlbSource,
  type CachedSceneSource,
  type LiveStep,
  type LiveTreeContext,
  type LiveTreeSources,
  type SceneScope,
} from './liveSceneTree';
import { projectTreeSettings, type ProjectSettings } from '../parser/projectSettingsParser';
import { NOTHING_CACHED } from './cacheSources';
import type { ParsedResource } from '../parser/parsedResource';
import { snapshotOver, type ResourceSnapshot } from '../resources/reading';
import type { LiveScenePass } from './liveScenePass';

/** The collapsed node at `path`, or null when a segment does not resolve. */
export function liveNodeAt(path: string, roots: readonly TscnNode[], ctx: LiveTreeContext) {
  return resolveLiveEntry(path, roots, ctx)?.node ?? null;
}

/**
 * The sources a live-tree builder reads: `sceneCache` and the tree settings of `settings`, which
 * default to no project and so to Godot's defaults.
 *
 * @canonical In tests, the scene cache and project tree settings of a live-tree builder
 */
export function sourcesOver(
  sceneCache: CachedSceneSource = NOTHING_CACHED,
  settings: ProjectSettings | null = null
): LiveTreeSources {
  return { sceneCache, project: projectTreeSettings(settings) };
}

/**
 * A scene cache that holds each scene path in `scenes` and no other path.
 *
 * @canonical In tests, a scene cache over scenes
 */
export function sceneCacheOver(scenes: Readonly<Record<string, TscnScene>>): CachedSceneSource {
  return { getCached: (path) => scenes[path] };
}

/**
 * The context of `main`'s pools, with each scene path in `scenes`, each GLB path in `glbs` and each
 * `.tres` path in `resources` cached and every other path not.
 *
 * @canonical In tests, a live-tree context over scenes
 */
export function contextOver(
  main: Pick<TscnScene, 'externalResources' | 'internalResources'>,
  scenes: Readonly<Record<string, TscnScene>>,
  glbs?: Readonly<Record<string, THREE.Object3D>>,
  resources: Readonly<Record<string, ParsedResource>> = {}
): LiveTreeContext {
  return {
    externalResources: main.externalResources,
    internalResources: main.internalResources,
    ...sourcesOver(sceneCacheOver(scenes)),
    ...(glbs ? { glbCache: { getCached: (path: string) => glbs[path] } } : {}),
    parsedFiles: {
      getCached: (path) => resources[path],
      loaded: (kind, path) => (kind === LOAD_OUTCOMES && scenes[path] ? { isFailed: false } : null),
    },
  };
}

/**
 * The snapshot of the resource files `tree`'s context caches, as a pass over it reads them.
 *
 * @canonical In tests, the snapshot a live scene pass reads
 */
export function treeSnapshot(tree: LiveTree): ResourceSnapshot {
  return snapshotOver(tree.ctx.parsedFiles ?? NOTHING_CACHED);
}

/** What `pass` binds in `tree`, reading the files `tree`'s context caches. */
export function runPass<Result>(pass: LiveScenePass<Result>, tree: LiveTree): ReadonlyMap<string, Result> {
  return pass(tree, treeSnapshot(tree));
}

/** The path of every node of `main`'s live tree, with each scene in `scenes` cached. */
export function livePathsOver(main: TscnScene, scenes: Readonly<Record<string, TscnScene>>): string[] {
  return livePathsOf(liveTreeOf(main.nodes, contextOver(main, scenes)));
}

/**
 * The path of every node of `tree`, parents before children.
 *
 * @canonical In tests, the path of every node of a live tree
 */
export function livePathsOf(tree: LiveTree): string[] {
  const paths: string[] = [];
  tree.fold(undefined, ({ path }, _, descend) => {
    paths.push(path);
    descend(undefined);
  });
  return paths;
}

/**
 * The step of `node` where it sits in a group of scope `scope`, over `sceneCache` and `glbCache`. A tree of
 * its own takes it, so a test that changes a cache in place asks again.
 *
 * @canonical In tests, the step of one node over caches
 */
export function stepOver(
  node: TscnNode,
  scope: SceneScope,
  sceneCache: CachedSceneSource,
  glbCache?: CachedGlbSource
): LiveStep {
  const ctx: LiveTreeContext = {
    externalResources: scope.externalResources,
    internalResources: scope.internalResources,
    ...sourcesOver(sceneCache),
    ...(glbCache ? { glbCache } : {}),
  };
  return new LiveTree([], ctx).stepOf(node, scope);
}

/**
 * The live tree of the scene text `content`, with each scene text of `scenes` and each `.tres` text of
 * `resources` loaded at its path.
 *
 * @canonical In tests, a live tree over scene text
 */
export function liveTreeOfText(
  content: string,
  scenes: Readonly<Record<string, string>> = {},
  resources: Readonly<Record<string, string>> = {}
): LiveTree {
  const parse = (text: string) => new TscnParser().parse(text);
  const main = parse(content);
  const loaded = Object.fromEntries(Object.entries(scenes).map(([path, text]) => [path, parse(text)]));
  const files = Object.fromEntries(
    Object.entries(resources).map(([path, text]) => [path, parseTresFile(text)])
  );
  return liveTreeOf(main.nodes, contextOver(main, loaded, undefined, files));
}

/** The live node of one `type` with `properties`, under a Node2D root named `Main`. */
export function liveNodeOfText(type: string, properties: string): LiveNode {
  const text = `[gd_scene format=3]\n\n[node name="Main" type="Node2D"]\n\n[node name="X" type="${type}" parent="."]\n${properties}\n`;
  return liveTreeOfText(text).at('Main/X')!.step.node;
}

/** A scene file with two parentless headings, which Godot refuses to instantiate (`packed_scene.cpp:207`). */
export const TWO_PARENTLESS_ROOTS = `[gd_scene format=3]

[node name="One" type="Node3D"]

[node name="Two" type="Node3D"]
`;

/** A scene file with a node `Main`, whose child `Body` instances `scenePath` and has one child, `Mark`. */
export function mainInstancing(scenePath: string): string {
  return `[gd_scene format=3]

[ext_resource type="PackedScene" path="${scenePath}" id="1"]

[node name="Main" type="Node3D"]

[node name="Body" parent="." instance=ExtResource("1")]

[node name="Mark" type="Node3D" parent="Body"]
`;
}
