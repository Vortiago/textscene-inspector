import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as logger from './logger.js';
import { subscribeToNothing } from './subscribeToNothing.js';

/** The calls of a node handle that a read of the tree's shape makes. */
export interface TreeNode {
  readonly path: string;
  readonly type: string;
  getChildren(): readonly TreeNode[];
  isInsideTree(): boolean;
}

/** Only a node has children: a Variant is a frozen `{ type, text }`. */
export function isNodeHandle<T>(value: T): value is Extract<T, TreeNode> {
  return typeof value === 'object' && value !== null && 'getChildren' in value;
}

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

/** Written only by `shapeOfScene`. A new revision replaces a scene's entry. */
// eslint-disable-next-line no-restricted-syntax -- perObject is core's, and this package imports no core
const shapesOf = new WeakMap<ReadableScene, { readonly revision: number; readonly shape: string }>();

/** One walk of the tree for each scene and revision, however many reads key on its shape. */
function shapeOfScene(scene: ReadableScene | undefined): string {
  if (!scene) return '';
  const revision = scene.revision();
  const kept = shapesOf.get(scene);
  if (kept?.revision === revision) return kept.shape;
  const shape = shapeOf(rootOf(scene));
  shapesOf.set(scene, { revision, shape });
  return shape;
}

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
  return node ? `${node.path}:${node.type}(${node.getChildren().map(shapeOf).join(',')})` : '';
}

interface PendingRead {
  readonly parse: unknown;
  readonly shape: string;
  readonly answer: Promise<unknown>;
}

/** Written only by `sharedRead`. A new text or shape replaces a read's entry. */
// eslint-disable-next-line no-restricted-syntax -- perObject is core's, and this package imports no core
const readsOf = new WeakMap<ReadableScene, Map<SceneRead<never, unknown>, PendingRead>>();

/** One read for each scene, text and shape, so two panels that show one answer read the tree once. */
function sharedRead<N extends TreeNode, T>(
  scene: ReadableScene<N>,
  read: SceneRead<N, T>,
  root: N,
  parse: unknown,
  shape: string
): Promise<T> {
  let reads = readsOf.get(scene);
  if (!reads) readsOf.set(scene, (reads = new Map()));
  const pending = reads.get(read);
  if (pending && pending.parse === parse && pending.shape === shape) return pending.answer as Promise<T>;
  const answer = read(root);
  const entry = { parse, shape, answer };
  reads.set(read, entry);
  // A read that fails stores nothing, so the next mount reads again.
  answer.catch(() => reads.get(read) === entry && reads.delete(read));
  return answer;
}
