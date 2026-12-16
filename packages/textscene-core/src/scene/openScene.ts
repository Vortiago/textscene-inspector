import type { PlaybackSource } from './playback/playbackMirror.js';
import { absolutePathOf } from './nodePathWalk.js';
import type { SceneGraph } from '../core/SceneGraph.js';
import { VARIANT_TYPE as T } from '../godot/variant/variantType.js';
import type { TscnExternalResource, TscnInternalResource } from '../parser/types.js';
import { fileExtension } from '../resources/fileExtension.js';
import { findExtResource, findSubResource } from '../resources/SubResourceResolver.js';
import type { ResourceProvider } from '../resources/ResourceProvider.js';
import { parseSubResourcePath, subResourcePath } from '../resources/subResourcePath.js';
import { loadedResourceType } from './loadedResourceType.js';
import type { LoadedResource } from './listed/listedProperties.js';
import type { NodeHandle } from './nodeHandle.js';
import { DEFAULT_ROOT_SCENE_PATH, parseSceneSource, type ParseResult } from './parseScene.js';
import type { SceneFailure, SceneFile } from './sceneFiles.js';
import { SceneListeners } from './sceneListeners.js';
import { SceneNodes } from './sceneNodes.js';
import type { CameraState } from './viewportCameras.js';
import type { PlaybackState } from './playback/scenePlayback.js';
import type { ScenePropertyState } from './loadPropertyAccess.js';
import { createSceneRuntime, type SceneRuntime, type SceneTree } from './sceneRuntime.js';
import { variantOf, type Variant } from './variant.js';
import { keepSceneCommands, SceneCommandLog } from './sceneCommands.js';
import { jobReportOf, setJobRecorder } from './jobStore.js';
import type { JobReport } from '../r3f/frameProfile/jobRecorder.js';

export { DEFAULT_ROOT_SCENE_PATH };

const NO_FILES: readonly SceneFile[] = [];

export interface OpenSceneOptions {
  /** The scene's text. Use null while absent and an empty string for a glTF root. */
  source: string | null;
  /** How the scene's `res://` files load. */
  provider: ResourceProvider;
  /** The path the scene opens under, which its relative paths resolve from. */
  rootScenePath?: string;
}

export interface Scene {
  recordJobs(enabled?: boolean): Promise<void>;
  jobs(events?: boolean): JobReport | null;
  readonly rootScenePath: string;
  readonly provider: ResourceProvider;
  /** The parse of the current text. The same object until `setSource` gives another text. */
  parse(): ParseResult;
  /** The parse with the host's writes laid on as instance overrides: what every view draws. */
  written(): SceneGraph | null;
  /** Replaces the text or clears it with null. A change frees the nodes and drops the writes. */
  setSource(source: string | null): void;
  /** Calls `listener` after a new parse, and a frame after writes or a tree change. Returns the removal. */
  subscribe(listener: () => void): () => void;
  /** Changes at once with each change a view draws: a new text, a write, or a load that changes the tree. */
  revision(): number;
  /** Each file the scene and the project name, by path, none after `dispose`. `subscribe` tells a change. */
  files(): readonly SceneFile[];
  /** Why the game refuses the whole scene, null where it loads or a read still loads. */
  sceneFailure(): SceneFailure | null;
  /** Lets go of every listener. A view of a disposed scene draws its last parse. */
  dispose(): void;
  /** `get_node` from the scene's root node: throws `Node not found` where `path` names no node. */
  getNode(path: string): NodeHandle;
  getNodeOrNull(path: string): NodeHandle | null;
  /** The names the scene's files set on the node at `path`, in file order. Throws as `getNode` does. */
  fileProperties(path: string): readonly string[];
  /** `load`: a value a property of a resource type takes. A missing file draws as a Missing resource. */
  load(path: string): Promise<Variant>;
  /** Calls `listener` when the node at `path` changes, or the tree's shape for null. Returns the removal. */
  observe(path: string | null, listener: () => void): () => void;
  /** The live path of the current Camera3D of the viewport at `viewport`, null for the root window. */
  currentCamera3D(viewport: string | null): string | null;
  /** The live path of the viewport's current Camera2D, null for none. */
  currentCamera2D(viewport: string | null): string | null;
  /** Each camera inside the tree by live path: its viewport, whether it is current and whether it can be. */
  cameras(): ReadonlyMap<string, CameraState>;
  /** What the calls left on the AnimationPlayer or AnimatedSprite2D at `livePath`, null before any call. */
  playback(livePath: string): PlaybackState | null;
  /** Where a view drew the current playback at `livePath`, else its playhead, null before any call. */
  playbackPosition(livePath: string): number | null;
  /** A view drew the clip time `time` of the playback `seeks` names, which the calls read as its position. */
  drawPlayback(livePath: string, seeks: number, time: number, isTurned?: boolean): void;
  /** Whether a ping-pong end turned the playback at `livePath`, so it runs against its speed. */
  isPlaybackTurned(livePath: string): boolean;
  /** A view drew the end of a clip that does not loop, in the playback `seeks` names: it stops. */
  endPlayback(livePath: string, seeks: number): void;
  /** A running view mounted the player at `livePath`: it plays its `autoplay`, as Godot's ready does. */
  readyPlayback(livePath: string): Promise<void>;
  /** A player's calls read the playback `source` holds, which a view on another thread draws. Null stops. */
  mirrorPlayback(source: PlaybackSource | null): void;
}

/** A section's class and texts, as a class's `_get` reads a resource, with the tables of its file. */
function sectionOf(
  section: TscnInternalResource | null,
  filePath: string,
  externals: readonly TscnExternalResource[]
): LoadedResource | null {
  return (
    section && { type: section.type, properties: section.data, resourceOf: tablesOf(filePath, externals) }
  );
}

/** A `SubResource` id names a section of `filePath`, and an `ExtResource` id a file its table lists. */
function tablesOf(
  filePath: string,
  externals: readonly TscnExternalResource[]
): LoadedResource['resourceOf'] {
  return (kind, id) => {
    if (kind === 'SubResource') return { path: subResourcePath(filePath, id) };
    const external = findExtResource(externals, id);
    return external ? { path: external.path } : null;
  };
}

export function openScene({ source, provider, rootScenePath: file }: OpenSceneOptions): Scene {
  const rootScenePath = file ?? DEFAULT_ROOT_SCENE_PATH;
  let currentSource = source;
  let parsed: ParseResult | null = null;
  let fileGraph: SceneGraph | null = null;
  /** Written only by `runtime`: made at the first lookup, so a scene no host asks of loads no tree. */
  let sceneRuntime: SceneRuntime | null = null;
  /** Written only by `dispose`: a read of the files after it would build a runtime that nothing disposes. */
  let isDisposed = false;
  let recordingRequest = 0;

  const keepFileGraph = (graph: SceneGraph) => {
    fileGraph = graph;
  };
  const parse = () => (parsed ??= parseSceneSource(currentSource, file, provider, keepFileGraph));
  const filesGraph = (): SceneGraph | null => scene.written() ?? fileGraph;
  const graph = (): SceneGraph | null => parse().sceneGraph;
  const properties: ScenePropertyState = {
    current: null,
    forAccess(access) {
      return (this.current ??= new access.SceneProperties(
        rootScenePath,
        () => graph()?.scenes.get(rootScenePath),
        (livePath) => tree()?.node(livePath) ?? null,
        (livePath) => writtenTree()?.node(livePath) ?? null,
        (path) => resource(path)
      ));
    },
  };
  const tree = (): SceneTree | null => {
    const current = graph();
    return current ? runtime().tree(current) : null;
  };
  const writtenTree = (): SceneTree | null => {
    const current = scene.written();
    return current ? runtime().tree(current) : null;
  };
  /** A sub-resource of the root scene, else of a scene the tree has loaded. */
  const sceneOf = (filePath: string) =>
    filePath === rootScenePath ? graph()?.scenes.get(rootScenePath) : runtime().loadedScene(filePath);
  const subResource = (path: string): TscnInternalResource | null => {
    const { filePath, subResourceId } = parseSubResourcePath(path);
    if (subResourceId === undefined) return null;
    const owner = sceneOf(filePath);
    return (owner && findSubResource(owner.internalResources, subResourceId)) ?? null;
  };
  /** A sub-resource of a scene through `subResource`, else the resource the loader parses of a file. */
  const resource = async (path: string): Promise<LoadedResource | null> => {
    const { filePath, subResourceId } = parseSubResourcePath(path);
    if (fileExtension(filePath) === '.tscn')
      return sectionOf(subResource(path), filePath, sceneOf(filePath)?.externalResources ?? []);
    const parsed = await runtime().loadedResource(filePath);
    if (!parsed) return null;
    const resourceOf = tablesOf(filePath, parsed.extResources);
    if (subResourceId === undefined)
      return { type: parsed.resourceType, properties: parsed.properties, resourceOf };
    return sectionOf(
      findSubResource(parsed.subResources, subResourceId) ?? null,
      filePath,
      parsed.extResources
    );
  };
  /** The class `load` gives: a sub-resource's heading names it, and no file is asked for one. */
  const resourceClass = async (path: string): Promise<string | null> =>
    parseSubResourcePath(path).subResourceId === undefined
      ? loadedResourceType(provider, path)
      : (subResource(path)?.type ?? null);
  const commands = new SceneCommandLog(source);
  const nodes = new SceneNodes({ graph, tree, resourceClass, resource }, properties, {
    written: (path) => listeners.written(path),
    commands,
  });
  const listeners = new SceneListeners((path) => nodes.getNodeOrNull(path)?.path ?? null);

  const scene: Scene = {
    async recordJobs(enabled = true) {
      if (isDisposed) throw new Error('Cannot record a disposed scene');
      const request = ++recordingRequest;
      if (!enabled) return setJobRecorder(scene);
      const { JobRecorder } = await import('../r3f/frameProfile/jobRecorder.js');
      if (!isDisposed && request === recordingRequest) setJobRecorder(scene, new JobRecorder(scene.revision));
    },
    jobs: (events) => jobReportOf(scene, events),
    rootScenePath,
    provider,
    parse,
    written() {
      const current = graph();
      return current && (properties.current?.writtenGraph(current) ?? current);
    },
    setSource(next) {
      if (next === currentSource) return;
      currentSource = next;
      parsed = null;
      fileGraph = null;
      nodes.clear();
      commands.textChanged(next);
      listeners.textChanged();
    },
    subscribe: (listener) => listeners.subscribe(listener),
    revision: () => listeners.revision(),
    files: () => (isDisposed ? NO_FILES : runtime().files(filesGraph()).files),
    sceneFailure: () => (isDisposed ? null : runtime().files(filesGraph()).failure),
    dispose() {
      isDisposed = true;
      setJobRecorder(scene);
      listeners.clear();
      sceneRuntime?.dispose();
      sceneRuntime = null;
    },
    getNode: (path) => nodes.getNode(path),
    getNodeOrNull: (path) => nodes.getNodeOrNull(path),
    fileProperties: (path) => nodes.fileProperties(nodes.getNode(path).path),
    async load(path) {
      const className = (await resourceClass(path)) ?? undefined;
      return variantOf({ type: T.OBJECT, resource: { path }, ...(className ? { className } : {}) });
    },
    observe: (path, listener) => listeners.observe(path, listener),
    currentCamera3D: (viewport) => nodes.cameras.camera3D(viewport),
    currentCamera2D: (viewport) => nodes.cameras.camera2D(viewport),
    cameras: () => nodes.cameras.states(),
    playback: (livePath) => nodes.playback.of(livePath),
    playbackPosition: (livePath) => nodes.playback.position(livePath),
    drawPlayback: (livePath, seeks, time, isTurned) =>
      nodes.playback.drew(livePath, { seeks, time }, isTurned ?? false),
    isPlaybackTurned: (livePath) => nodes.playback.isTurned(livePath),
    endPlayback: (livePath, seeks) => nodes.playback.ended(livePath, seeks),
    readyPlayback: (livePath) => nodes.readyPlayback(absolutePathOf(livePath)),
    mirrorPlayback: (source) => nodes.mirrorPlayback(source),
  };

  function runtime(): SceneRuntime {
    if (!sceneRuntime) {
      sceneRuntime = createSceneRuntime(scene);
      sceneRuntime.subscribe(() => listeners.treeChanged());
      sceneRuntime.subscribeFiles(() => listeners.filesChanged());
    }
    return sceneRuntime;
  }

  keepSceneCommands(scene, commands);
  return scene;
}
