import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useSceneTreeSubscription, useTreeSnapshot } from './currentCamera.js';
import type { NodeHandle } from '../scene/nodeHandle.js';
import type { ParseResult } from '../scene/parseScene.js';
import type { Scene } from '../scene/openScene.js';
import * as logger from '../logger.js';
import { sceneRootOf } from '../scene/rootWindow.js';
import { perObject } from '../shaders/pipeline/perObject.js';

/** An async read of the scene from its root node, such as a count or a class walk. */
type SceneRead<T> = (root: NodeHandle) => Promise<T>;

/** Whether the node or one below it is of `className`, stopping at a viewport, whose content draws apart. */
export async function holdsClassOutsideViewport(node: NodeHandle, className: string): Promise<boolean> {
  const [isOfClass, isViewport] = await Promise.all([
    node.call('is_class', className),
    node.call('is_class', 'Viewport'),
  ]);
  if (isOfClass === true) return true;
  if (isViewport === true) return false;
  const answers = await Promise.all(
    node.getChildren().map((child) => holdsClassOutsideViewport(child, className))
  );
  return answers.includes(true);
}

const shapeOfScene = (scene: Scene | undefined): string => (scene ? shapeOf(sceneRootOf(scene)) : '');

/** The answer of `read` and the text and tree shape it read, the last that landed for this scene. */
interface LandedAnswer<T> {
  readonly parse: ParseResult | null;
  readonly shape: string;
  readonly value: T | null;
}

export interface SceneAnswer<T> extends LandedAnswer<T> {
  /** False while a read of a newer text or tree is on its way. */
  readonly isCurrent: boolean;
}

/** The last answer that landed, kept through an edit so a chip stays up until the new answer lands. */
export function useSceneRead<T>(scene: Scene | undefined, read: SceneRead<T>): T | null {
  return useSceneAnswer(scene, read)?.value ?? null;
}

/** Null until a first read lands. A write moves no owner and no class, so it reads nothing again. */
export function useSceneAnswer<T>(scene: Scene | undefined, read: SceneRead<T>): SceneAnswer<T> | null {
  const parse = useSyncExternalStore(useSceneTreeSubscription(scene), () => scene?.parse() ?? null);
  const shape = useTreeSnapshot(scene, shapeOfScene);
  const start = useCallback((): LandingRead<LandedAnswer<T>> => {
    const root = scene ? sceneRootOf(scene) : null;
    const value = root && scene ? sharedRead(scene, read, root, parse, shape) : Promise.resolve(null);
    const answer = value.then(
      (landed) => ({ parse, shape, value: landed }),
      (error: unknown) => {
        // A read that fails over nodes still in the tree lands as no answer, so no reader waits forever.
        if (!root?.isInsideTree()) throw error;
        logger.error(`expected the scene's nodes to read, got ${String(error)}`);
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
  readonly root: NodeHandle | null;
  readonly answer: Promise<T>;
}

/** The last answer that landed for this scene, read again on each new `start`. Null until one lands. */
export function useLandedRead<T>(scene: Scene | undefined, start: (() => LandingRead<T>) | null): T | null {
  const [landed, setLanded] = useState<{ scene: Scene | undefined; answer: T } | null>(null);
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
        if (root?.isInsideTree()) logger.error(`expected the scene's nodes to read, got ${String(error)}`);
      });
    return () => {
      isLatest = false;
    };
  }, [scene, start]);
  return landed && landed.scene === scene ? landed.answer : null;
}

function shapeOf(node: NodeHandle | null): string {
  return node ? `${node.path}:${node.type}(${node.getChildren().map(shapeOf).join(',')})` : '';
}

interface PendingRead {
  readonly parse: ParseResult | null;
  readonly shape: string;
  readonly answer: Promise<unknown>;
}

/** Written only by `sharedRead`. A new text or shape replaces a read's entry. */
const readsOf = perObject((_scene: Scene) => new Map<SceneRead<unknown>, PendingRead>());

/** One read for each scene, text and shape, so two panels that show one answer read the tree once. */
function sharedRead<T>(
  scene: Scene,
  read: SceneRead<T>,
  root: NodeHandle,
  parse: ParseResult | null,
  shape: string
): Promise<T> {
  const reads = readsOf(scene);
  const pending = reads.get(read);
  if (pending?.parse === parse && pending.shape === shape) return pending.answer as Promise<T>;
  const answer = read(root);
  const entry = { parse, shape, answer };
  reads.set(read, entry);
  // A read that fails stores nothing, so the next mount reads again.
  answer.catch(() => reads.get(read) === entry && reads.delete(read));
  return answer;
}
