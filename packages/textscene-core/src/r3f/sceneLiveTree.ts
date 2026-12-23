import type { ParsedScene, SceneGraph } from '../core/SceneGraph.js';
import { isEditableInstanceAt } from './editableInstance.js';
import type { ResourceReference } from '../godot/variant/variantValue.js';
import {
  projectDefaultEnvironmentPath,
  projectFontPath,
  projectRenderingMethod,
  projectThemePath,
  projectTreeSettings,
  projectViewportSize,
  type ProjectSettings,
  type ProjectTreeSettings,
  type ProjectViewportSize,
} from '../parser/projectSettingsParser.js';
import type { SceneScope, TscnScene } from '../parser/types.js';
import { PROJECT_FILE_PATH } from '../godot/project/project.js';
import type { LoadedSettingsFile } from '../resources/projectSettingsFile.js';
import { memoisedImport } from '../resources/memoisedImport.js';
import {
  sceneFailingReads,
  sceneFileReads,
  type FailingReads,
  type FileRead,
} from '../resources/loadFailure/fileReads.js';
import {
  createSceneFileWalk,
  type WalkInput,
  type WalkStart,
} from '../resources/sceneFiles/sceneFileWalk.js';
import type { ResourceLoader } from '../resources/ResourceLoader.js';
import { literalPathOf } from '../resources/SubResourceResolver.js';
import type { GlbPart } from '../scene/nodeHandle.js';
import type { Scene } from '../scene/openScene.js';
import {
  bindSceneRuntime,
  type SceneRuntime,
  type SceneTree,
  type ContainerVisibility,
  type SceneTreeNode,
  type TreeCamera,
} from '../scene/sceneRuntime.js';
import { descendsFromClass } from '../godot/classdb/classBaseTypes.js';
import { scopeOf } from '../resources/liveNode.js';
import { declaredResourcePath } from '../resources/subResourcePath.js';
import { isCamera2DType, isCamera3DType } from './cameraNodeTypes.js';
import { perObject } from '@textscene/utils/perObject';
import type { ContainerWrite } from '../core/childVisibility.js';
import { nodeRegistry } from '../core/NodeRegistry.js';
import { remoteTargetsOf } from '../nodes/shared/remotetransform/remoteTargets.js';
import { sortableChildCount, writtenSlotOf } from './canvasItemPass/writtenVisibility.js';
import {
  awaitedInstanceOf,
  requestGltf,
  requestSceneChain,
  settledMaterialChildren,
} from './sceneInstances.js';
import { headedLinkOf, liveTreeOf, type LiveLink, type LiveTree } from './liveSceneTree.js';
import { nodePathUniquePaths } from './nodePathUniqueNames.js';
import { glbParts } from './internal/glb-scene-root/glbHierarchy.js';
import { relativeTo } from '../utils/nodePath.js';
import { resourcePipelineOf } from './sceneResourcePipeline.js';
import { drawnInstanceDefault } from './instanceUniforms/drawnDefaults.js';
import { currentSharedTree, subscribeToLoadTicks } from './useLiveSceneTree.js';
import { liveFilesOf } from './liveFiles.js';
import { placedPropertiesOf } from './placedProperty.js';
import { followSceneSettings, type SceneSettings } from './sceneSettings.js';

const loadDefaults = memoisedImport(() => import('./instanceUniforms/declaredDefault.js'));

/** The resource an id of a node's own texts names, at its path in the file that wrote it (ADR-0051). */
function resourceInScope(scope: SceneScope, rootScenePath: string) {
  return (kind: 'ExtResource' | 'SubResource', id: string): ResourceReference | null => {
    const path = declaredResourcePath(kind, id, scope, rootScenePath);
    return path === null ? null : { path };
  };
}

/** How many instances enclose the scene that declares `link`'s node. */
const declaringDepth = (link: LiveLink) =>
  scopeOf(link.raw, link.group.scope).instancedScenePaths?.length ?? 0;

/** How many instances enclose the deepest scene a merged instance root opens, or null for another node. */
const openedDepth = ({ step }: LiveLink) =>
  step.isMerged ? (step.scope.instancedScenePaths?.length ?? 0) : null;

/** Whether `root` opens the scene at `depth`: each scene of its chain of inherited roots, as one instance. */
function opensSceneAt(root: LiveLink, depth: number): boolean {
  const deepest = openedDepth(root);
  return deepest !== null && declaringDepth(root) < depth && depth <= deepest;
}

/** The root of the scene that declares the node, as `add_child` under `instantiate` sets the owner. */
function ownerOf(tree: LiveTree, link: LiveLink, ancestors: readonly LiveLink[]): LiveLink | null {
  if (ancestors.length === 0 || link.raw.isUnowned) return null;
  // A typed child attached under an imported frame still belongs to its declaring scene.
  if (link.raw.importedAs) return headedLinkOf(tree, link);
  const depth = declaringDepth(link);
  for (let index = ancestors.length - 1; index > 0; index--) {
    if (opensSceneAt(ancestors[index]!, depth)) return ancestors[index]!;
  }
  return ancestors[0]!;
}

/** The scene the host opened: its path, and the instances its `[editable]` lines name. */
interface RootScene {
  readonly graph: SceneGraph;
  readonly loader: ResourceLoader;
  readonly method: ReturnType<typeof projectRenderingMethod>;
  readonly settings: ProjectSettings | null;
  readonly scenePath: string;
  readonly editablePaths: readonly string[];
}

function treeNodeOf(
  tree: LiveTree,
  link: LiveLink,
  ancestors: readonly LiveLink[],
  root: RootScene,
  placed: ReturnType<typeof placedPropertiesOf>
): SceneTreeNode {
  const { node, groups, scope } = link.step;
  const parent = ancestors.at(-1) ?? null;
  const instanceShaderDefaults = async (name?: string) =>
    (await loadDefaults()).declaredDefaults(tree, link, ancestors, root, name);
  return {
    name: node.name,
    type: node.type,
    importedFrame: node.importedAs === 'skeleton' || node.importedAs === 'boneAttachment',
    rawProperties: node.rawProperties,
    childNames: groups.flatMap((group) => group.children.map((child) => child.name)),
    glbParts: () => glbPartsBelow(tree, link),
    importedSurfaceCount: () => importedSurfaceCountOf(tree, link),
    resourceOf: resourceInScope(scope, root.scenePath),
    containerVisibility: parent && containerVisibilityOf(tree, link, parent),
    sortedProperty: (property) =>
      nodeRegistry.sortedProperties(node.type)?.(node, sortableChildCount(tree, link.step))[property],
    placedProperty: (property) => placed(link, property),
    remoteTargets: (writes, newPath) => remoteTargetsOf(tree, link, writes, newPath),
    inheritingCanvasItems: async () =>
      (await settledMaterialChildren(tree, link, root.loader, 'canvas'))?.paths ?? [],
    instanceShaderDefault: async (name) =>
      drawnInstanceDefault(root.graph, link.path, name) ?? (await instanceShaderDefaults(name)).get(name),
    instanceShaderDefaults,
    sceneFilePath: ancestors.length === 0 ? root.scenePath : (link.step.instancePath ?? ''),
    ownerPath: () => ownerOf(tree, link, ancestors)?.path ?? null,
    isEditableInstance: () => isEditableInstanceAt(link.path, tree.roots, tree.ctx, root.editablePaths),
  };
}

function glbPartsBelow(tree: LiveTree, link: LiveLink): readonly GlbPart[] {
  const root = headedLinkOf(tree, link);
  const glb = root.step.groups[0]?.glb;
  if (!glb) return [];
  return glbParts(glb, root.step.node.children).get(relativeTo(root.path, link.path)!) ?? [];
}

/** A mesh with one primitive has no parts, since its node draws that primitive. */
function importedSurfaceCountOf(tree: LiveTree, link: LiveLink): number | null {
  const { importedAs, type } = link.step.node;
  if (!importedAs || type !== 'MeshInstance3D') return null;
  return glbPartsBelow(tree, link).length || 1;
}

function containerVisibilityOf(tree: LiveTree, link: LiveLink, parent: LiveLink): ContainerVisibility | null {
  const slot = writtenSlotOf(tree, parent.step, link.raw);
  if (!slot) return null;
  const container = parent.step.node;
  const write = nodeRegistry.childVisibilityWrite(container.type);
  return {
    visible: slot.visible,
    containerPath: parent.path,
    writesFor: (visible) => write?.(container, slot.index, slot.count, visible) ?? NO_CONTAINER_WRITES,
  };
}

const NO_CONTAINER_WRITES: readonly ContainerWrite[] = [];

/** Each camera a view can draw through, in the pre-order `NOTIFICATION_ENTER_TREE` takes. */
const camerasIn = perObject((loader: ResourceLoader) =>
  perObject((tree: LiveTree): readonly TreeCamera[] => camerasOf(tree, loader))
);

function camerasOf(tree: LiveTree, loader: ResourceLoader): readonly TreeCamera[] {
  const cameras: TreeCamera[] = [];
  tree.fold<string | null, void>(null, (link, viewport, descend) => {
    if (awaitedInstanceOf(link, loader)) return;
    const { type, rawProperties, importedAs } = link.step.node;
    const dimension = isCamera3DType(type) ? '3D' : isCamera2DType(type) ? '2D' : null;
    // Nothing mounts the camera of a GLB, so no viewport can draw through it.
    if (dimension && !importedAs) cameras.push({ path: link.path, type, dimension, viewport, rawProperties });
    descend(descendsFromClass(type, 'Viewport') ? link.path : viewport);
  });
  return cameras;
}

/** The scene's view of one Live scene tree: a node is found once every instance above it has loaded. */
/** A heading can seat a node under a walked one from an unloaded instance beside it: a miss loads those. */
function requestAwaitedChildren(tree: LiveTree, loader: ResourceLoader, walked: readonly LiveLink[]): void {
  for (const parent of walked)
    for (const group of parent.step.groups)
      for (const child of group.children) {
        const link = tree.at(`${parent.path}/${child.name}`);
        const awaited = link && awaitedInstanceOf(link, loader);
        if (awaited) requestSceneChain(loader, awaited);
      }
}

function sceneTreeOf(
  tree: LiveTree,
  loader: ResourceLoader,
  root: RootScene,
  contentScaleSize: ProjectViewportSize
): SceneTree {
  let read: ReturnType<typeof placedPropertiesOf> | undefined;
  const placed: ReturnType<typeof placedPropertiesOf> = (link, property) => {
    read ??= placedPropertiesOf(tree, liveFilesOf(loader).current());
    return read(link, property);
  };
  return {
    contentScaleSize,
    node(livePath) {
      const names = livePath.split('/');
      const ancestors: LiveLink[] = [];
      let link: LiveLink | null = null;
      for (let depth = 1; depth <= names.length; depth++) {
        if (link) ancestors.push(link);
        link = tree.at(names.slice(0, depth).join('/'));
        if (!link) {
          requestAwaitedChildren(tree, loader, ancestors);
          return null;
        }
        const awaited = awaitedInstanceOf(link, loader);
        if (awaited) {
          requestSceneChain(loader, awaited);
          return null;
        }
        // The root of a glTF the host opens draws the file, and the file's nodes join once it loads.
        const { glbPath } = link.step.node;
        if (glbPath) requestGltf(loader, glbPath);
      }
      return link && treeNodeOf(tree, link, ancestors, root, placed);
    },
    uniquePaths: (livePath) => nodePathUniquePaths(livePath, tree.roots, tree.ctx),
    cameras: () => camerasIn(loader)(tree),
  };
}

const NO_EDITABLE_PATHS: readonly string[] = [];

function rootSceneOf(
  scene: Scene,
  graph: SceneGraph,
  loader: ResourceLoader,
  settings: ProjectSettings | null
): RootScene {
  const editablePaths = graph.scenes.get(graph.rootScene)?.editableInstances ?? NO_EDITABLE_PATHS;
  return {
    graph: scene.parse().sceneGraph ?? graph,
    scenePath: scene.rootScenePath,
    editablePaths,
    loader,
    method: projectRenderingMethod(settings),
    settings,
  };
}

const NO_CAMERAS: readonly TreeCamera[] = [];
const NO_TREE: Omit<SceneTree, 'contentScaleSize'> = {
  node: () => null,
  uniquePaths: () => new Map(),
  cameras: () => NO_CAMERAS,
};

/** Godot loads these files as the game starts, for every scene (theme_db.cpp:52-53). */
function projectReads(settings: ProjectSettings | null): FileRead[] {
  const named: [string | null, string][] = [
    [projectDefaultEnvironmentPath(settings), 'Environment'],
    [projectThemePath(settings), 'Theme'],
    [projectFontPath(settings), 'Font'],
  ];
  return named.flatMap(([path, type]) => (path?.startsWith('res://') ? [{ path, type }] : []));
}

const settingsFileRead = (path: string): FileRead => ({ path, type: 'ProjectSettings' });

/** The files the settings name, under each settings file that names them. */
function settingsStarts({ settings, gameFiles }: SceneSettings): WalkStart[] {
  const reads = projectReads(settings);
  if (!gameFiles) return [{ owner: PROJECT_FILE_PATH, reads }];
  const gameReads = [...reads, ...gameFiles.map(({ path }) => settingsFileRead(path))];
  return gameFiles.map((file) => ({
    owner: file.path,
    // eslint-disable-next-line work/no-nested-scan -- three settings files at most, and six reads
    reads: gameReads.filter(({ path }) => namesFile(file, path)),
  }));
}

function namesFile({ writes }: LoadedSettingsFile, path: string): boolean {
  return writes.some(
    ([, value]) => value !== null && (value.trim() === path || literalPathOf(value) === path)
  );
}

/** What the engine reads of the project for every scene. Built once: a drag asks for it on each frame. */
const projectStartsOf = perObject((read: SceneSettings): readonly WalkStart[] => {
  if (read.settings === null && !read.isReading) return [];
  const settingsFiles = read.gameFiles?.map(({ path }) => path) ?? [PROJECT_FILE_PATH];
  const engine = { owner: null, reads: settingsFiles.map(settingsFileRead), isReading: read.isReading };
  return [engine, ...settingsStarts(read)];
});

/** The root's failing reads, judged on its text: the same while the text stays, however the nodes move. */
type FailingOf = (root: ParsedScene) => FailingReads;

function rootInput(root: ParsedScene | undefined, failingOf: FailingOf): WalkInput {
  if (!root) return { starts: [], failing: null };
  const { failing, parseStop } = failingOf(root);
  // A write can drop a read the file on disk still makes, so each failing read's file is judged too.
  const reads = sceneFileReads(root.path, root);
  const read = new Set(reads.map(({ path }) => path));
  const unwritten = failing.flatMap(({ path }) => (read.has(path) ? [] : [{ path, type: null }]));
  return {
    starts: [
      { owner: root.path, reads },
      { owner: root.path, reads: unwritten, isJudgedOnly: true },
    ],
    failing: { scene: root.path, reads: failing, parseStop },
  };
}

function walkInput(graph: SceneGraph | null, read: SceneSettings, failingOf: FailingOf): WalkInput {
  const { starts: scene, failing } = rootInput(graph?.scenes.get(graph.rootScene), failingOf);
  return { starts: [...scene, ...projectStartsOf(read)], failing };
}

/** One entry: a write keeps the root's `fileValues`, so a drag judges the text once. */
function lastFailingReads(): FailingOf {
  let last: { values: ParsedScene['fileValues']; path: string; reads: FailingReads } | null = null;
  return (root) => {
    if (last && root.fileValues && last.values === root.fileValues && last.path === root.path)
      return last.reads;
    const reads = sceneFailingReads(root.path, root);
    last = { values: root.fileValues, path: root.path, reads };
    return reads;
  };
}

/** The Live scene tree of `scene`, over the loader every view of it shares. */
function sceneRuntimeOf(scene: Scene): SceneRuntime {
  const { loader } = resourcePipelineOf(scene);
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  const fileListeners = new Set<() => void>();
  const notifyFiles = () => {
    for (const listener of [...fileListeners]) listener();
  };
  const fileWalk = createSceneFileWalk(loader, notifyFiles);
  const failingOf = lastFailingReads();
  const bus = loader.fileEventBus;
  let read: SceneSettings = { settings: null, gameFiles: null, isReading: bus !== null };
  /** Written only by `files`. A write moves the graph on each drag frame, so equal reads keep the input. */
  let walked: { graph: SceneGraph | null; read: SceneSettings; key: string; input: WalkInput } | null = null;
  let project: ProjectTreeSettings = projectTreeSettings(null);
  let contentScaleSize = projectViewportSize(null);
  const land = (landed: SceneSettings) => {
    const isChanged = landed.settings !== read.settings;
    read = landed;
    if (isChanged) {
      project = projectTreeSettings(landed.settings);
      contentScaleSize = projectViewportSize(landed.settings);
      notify();
    }
    notifyFiles();
  };
  const stopSettings = bus && followSceneSettings(scene, bus, land);
  const stopTicks = subscribeToLoadTicks(loader, notify);
  return {
    tree(graph: SceneGraph) {
      const shared = currentSharedTree(graph, loader, project);
      return shared
        ? sceneTreeOf(
            liveTreeOf(shared.roots, shared.ctx),
            loader,
            rootSceneOf(scene, graph, loader, read.settings),
            contentScaleSize
          )
        : { ...NO_TREE, contentScaleSize };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    files(graph) {
      if (walked?.graph !== graph || walked.read !== read) {
        const next = walkInput(graph, read, failingOf);
        const key = JSON.stringify(next);
        walked = { graph, read, key, input: key === walked?.key ? walked.input : next };
      }
      return fileWalk.files(walked.input);
    },
    subscribeFiles(listener) {
      fileListeners.add(listener);
      return () => fileListeners.delete(listener);
    },
    loadedScene: (scenePath) => loader.getCached<TscnScene>('scene', scenePath) ?? null,
    loadedResource: (path) => loader.parsedResource(path),
    dispose() {
      fileWalk.dispose();
      fileListeners.clear();
      listeners.clear();
      stopTicks();
      stopSettings?.();
    },
  };
}

bindSceneRuntime(sceneRuntimeOf);
