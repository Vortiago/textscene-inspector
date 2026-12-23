import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as logger from './logger.js';
import { perObject } from './perObject.js';
import { subscribeToNothing } from './subscribeToNothing.js';
import type { TreeNode, TreePart } from './treeNode.js';

/** The calls of an open scene that these hooks make, so this package imports no renderer. */
export interface ReadableScene<N extends TreeNode = TreeNode> {
  /** A new result for each new text, so its identity marks the text a read saw. */
  parse(): unknown;
  subscribe(listener: () => void): () => void;
  observe(path: string | null, listener: () => void): () => void;
  getNodeOrNull(path: string): N | null;
  /** Changes with each change of the text, the writes or the tree. */
  revision(): number;
}

/** An async read of the scene from its root node, such as a count or a class walk. */
type SceneRead<N, T> = (root: N) => Promise<T>;

/** A load can enter a node and a call can move a camera, so a reader of the tree hears both. */
function subscribeToSceneTree(scene: ReadableScene | undefined, listener: () => void): () => void {
  if (!scene) return () => {};
  const stopViews = scene.subscribe(listener);
  const stopTree = scene.observe(null, listener);
  return () => {
    stopViews();
    stopTree();
  };
}

/** A `useSyncExternalStore` subscription to the scene's changes, stable while the scene is. */
export function useSceneTreeSubscription(
  scene: ReadableScene | undefined
): (listener: () => void) => () => void {
  return useCallback((listener: () => void) => subscribeToSceneTree(scene, listener), [scene]);
}

/** `read` of the scene, kept until its tree changes. A stable `read`, as its identity keys the answer. */
export function useTreeSnapshot<S extends ReadableScene | undefined, T>(scene: S, read: (scene: S) => T): T {
  const observeTree = useSceneTreeSubscription(scene);
  const kept = useRef<{ scene: S; read: (scene: S) => T; value: T } | null>(null);
  const subscribe = useCallback(
    (onChange: () => void) => {
      // The tree may change between the render and the subscription, which React reads again after.
      kept.current = null;
      return observeTree(() => {
        kept.current = null;
        onChange();
      });
    },
    [observeTree]
  );
  return useSyncExternalStore(subscribe, () => {
    const hit = kept.current;
    if (hit && hit.scene === scene && hit.read === read) return hit.value;
    const value = read(scene);
    kept.current = { scene, read, value };
    return value;
  });
}

/** `read(scene)`, rendered again on each change of the scene, and `fallback` without a scene. */
export function useSceneSnapshot<S extends ReadableScene, T>(
  scene: S | undefined,
  read: (scene: S) => T,
  fallback: T
): T {
  const snapshot = () => (scene ? read(scene) : fallback);
  return useSyncExternalStore(scene?.subscribe ?? subscribeToNothing, snapshot, snapshot);
}

const NO_FILES: readonly never[] = [];

/** `scene.files()`, rendered again on each change. No files without a scene. */
export function useSceneFiles<F>(
  scene: (ReadableScene & { files(): readonly F[] }) | undefined
): readonly F[] {
  return useSceneSnapshot(scene, (current) => current.files(), NO_FILES);
}

const rootOf = <N extends TreeNode>(scene: ReadableScene<N>): N | null => scene.getNodeOrNull('.');

/** One walk of the tree for each scene and revision, however many reads key on its shape. */
const shapeAtRevision = perObject((scene: ReadableScene) => shapeOf(rootOf(scene)), {
  stamp: (scene) => scene.revision(),
});

const shapeOfScene = (scene: ReadableScene | undefined): string => (scene ? shapeAtRevision(scene) : '');

/** The answer of `read` and the text and tree shape it read, the last that landed for this scene. */
interface LandedAnswer<T> {
  readonly parse: unknown;
  readonly shape: string;
  readonly value: T | null;
}

interface SceneAnswer<T> extends LandedAnswer<T> {
  /** False while a read of a newer text or tree is on its way. */
  readonly isCurrent: boolean;
}

/** The last answer that landed, kept through an edit so a chip stays up until the new answer lands. */
export function useSceneRead<N extends TreeNode, T>(
  scene: ReadableScene<N> | undefined,
  read: SceneRead<N, T>
): T | null {
  return useSceneAnswer(scene, read)?.value ?? null;
}

/** Null until a first read lands. A write moves no owner and no class, so it reads nothing again. */
export function useSceneAnswer<N extends TreeNode, T>(
  scene: ReadableScene<N> | undefined,
  read: SceneRead<N, T>
): SceneAnswer<T> | null {
  const parse = useSyncExternalStore(useSceneTreeSubscription(scene), () => scene?.parse() ?? null);
  const shape = useTreeSnapshot(scene, shapeOfScene);
  const start = useCallback((): LandingRead<LandedAnswer<T>> => {
    const root = scene ? rootOf(scene) : null;
    const value = root && scene ? sharedRead(scene, read, root, parse, shape) : Promise.resolve(null);
    const answer = value.then(
      (landed) => ({ parse, shape, value: landed }),
      (error: unknown) => {
        // A read that fails over nodes still in the tree lands as no answer, so no reader waits forever.
        if (!root?.isInsideTree()) throw error;
        logReadFailure(error);
        return { parse, shape, value: null };
      }
    );
    return { root, answer };
  }, [scene, read, parse, shape]);
  const landed = useLandedRead(scene, start);
  return useMemo(
    () => landed && { ...landed, isCurrent: landed.parse === parse && landed.shape === shape },
    [landed, parse, shape]
  );
}

/** An async read over the nodes below `root`, which a new text frees. */
export interface LandingRead<T> {
  readonly root: TreeNode | null;
  readonly answer: Promise<T>;
}

/** The last answer that landed for this scene, read again on each new `start`. Null until one lands. */
export function useLandedRead<T>(
  scene: ReadableScene | undefined,
  start: (() => LandingRead<T>) | null
): T | null {
  const [landed, setLanded] = useState<{ scene: ReadableScene | undefined; answer: T } | null>(null);
  useEffect(() => {
    if (!start) return undefined;
    let isLatest = true;
    const { root, answer } = start();
    answer
      .then((value) => {
        if (isLatest) setLanded({ scene, answer: value });
      })
      .catch((error: unknown) => {
        // A new text frees the nodes during the read, and the read runs again over the new ones.
        if (root?.isInsideTree()) logReadFailure(error);
      });
    return () => {
      isLatest = false;
    };
  }, [scene, start]);
  return landed && landed.scene === scene ? landed.answer : null;
}

function logReadFailure(error: unknown): void {
  logger.error(`expected the scene's nodes to read, got ${String(error)}`);
}

function shapeOf(node: TreeNode | null): string {
  if (!node) return '';
  const children = [...node.getChildren().map(shapeOf), ...node.getGlbParts().map(partShapeOf)];
  return `${node.path}:${node.type}(${children.join(',')})`;
}

function partShapeOf({ name, parts }: TreePart): string {
  return `${name}(${parts.map(partShapeOf).join(',')})`;
}

interface PendingRead {
  readonly parse: unknown;
  readonly shape: string;
  readonly answer: Promise<unknown>;
}

/** Written only by `sharedRead`. A new text or shape replaces a read's entry. */
const readsOf = perObject((_scene: ReadableScene) => new Map<SceneRead<never, unknown>, PendingRead>());

/** One read for each scene, text and shape, so two panels that show one answer read the tree once. */
function sharedRead<N extends TreeNode, T>(
  scene: ReadableScene<N>,
  read: SceneRead<N, T>,
  root: N,
  parse: unknown,
  shape: string
): Promise<T> {
  const reads = readsOf(scene);
  const pending = reads.get(read);
  if (pending && pending.parse === parse && pending.shape === shape) return pending.answer as Promise<T>;
  const answer = read(root);
  const entry = { parse, shape, answer };
  reads.set(read, entry);
  // A read that fails stores nothing, so the next mount reads again.
  answer.catch(() => reads.get(read) === entry && reads.delete(read));
  return answer;
}
