/**
 * The registry for AnimationPlayer value tracks that are not transforms
 * (ADR-0016, ADR-0017). The mixer drives transforms only (ADR-0011), so the
 * player pushes each sampled value to a setter the target registered. The
 * stable context re-renders only the target whose value changes.
 */

import { useCallback, useEffect, useRef } from 'react';
import { useNodePath } from './NodePathContext';
import { createPushStoreContext, usePushedFold, type PushStore } from './pushStore';
import type { Rgba } from '../../godot/math/math';

/**
 * A flat tuple whose arity the property decides: `frame` is `[n]`, `modulate` `[r,g,b,a]`, `size`
 * `[x,y,z]`. `null` means the driver released it.
 */
export type AnimatedValueRegistry = PushStore<readonly number[]>;

/** The key of a node's property: property names never contain `:`, so this is unambiguous. */
export function animatedValueKey(nodePath: string, property: string): string {
  return `${nodePath}${KEY_PROPERTY_SEPARATOR}${property}`;
}

const KEY_PROPERTY_SEPARATOR = ':';
const NO_KEYS: readonly string[] = [];

const { Provider: AnimatedValueProvider, useStore: useAnimatedValueRegistry } =
  createPushStoreContext<readonly number[]>('AnimatedValueContext');

export { AnimatedValueProvider, useAnimatedValueRegistry };

/**
 * The decoded pushed value of this node's `property`, or `null` when none is
 * pushed and the authored value shows. `decode` is read through a ref, so an
 * inline lambda does not re-subscribe every render.
 */
export function useAnimatedValue<T>(property: string, decode: (tuple: readonly number[]) => T): T | null {
  return useAnimatedValueAt(useNodePath(), property, decode);
}

/** The pushed colour of this node's `property`, or `null` where the authored one shows. */
export function useAnimatedRgba(property: string): Rgba | null {
  return useAnimatedValue(property, rgbaOf);
}

export function rgbaOf(tuple: readonly number[]): Rgba {
  return { r: tuple[0] ?? 1, g: tuple[1] ?? 1, b: tuple[2] ?? 1, a: tuple[3] ?? 1 };
}

/**
 * {@link useAnimatedValue} for the node at `nodePath`, for a caller that renders the node's own
 * provider, where `useNodePath` still answers with the parent's path.
 */
export function useAnimatedValueAt<T>(
  nodePath: string | null,
  property: string,
  decode: (tuple: readonly number[]) => T
): T | null {
  const keys = nodePath === null ? NO_KEYS : [animatedValueKey(nodePath, property)];
  return usePushedFold<readonly number[], T | null>(
    useAnimatedValueRegistry(),
    keys,
    (_, __, tuple: readonly number[] | null) => (tuple === null ? null : decode(tuple)),
    null
  );
}

const NO_VISIBILITY: ReadonlyMap<string, boolean> = new Map();

/**
 * The `visible` an AnimationPlayer drives on the nodes at `paths`, by path: only the paths with a
 * driven value are in the map. It changes with a driven value, not with each frame of one.
 */
export function useAnimatedVisibility(paths: readonly string[]): ReadonlyMap<string, boolean> {
  const keys = paths.map((path) => animatedValueKey(path, 'visible'));
  return usePushedFold(
    useAnimatedValueRegistry(),
    keys,
    (visible, key, value: readonly number[] | null) => withPushedVisible(visible, nodePathOfKey(key), value),
    NO_VISIBILITY
  );
}

/** The node path an {@link animatedValueKey} names. */
export function nodePathOfKey(key: string): string {
  return key.slice(0, key.lastIndexOf(KEY_PROPERTY_SEPARATOR));
}

/**
 * `values` with `key` set to the `visible` a pushed tuple holds, or removed for a released one. The
 * same map where nothing changes, so a steady push re-renders nothing.
 */
export function withPushedVisible<K>(
  values: ReadonlyMap<K, boolean>,
  key: K,
  value: readonly number[] | null
): ReadonlyMap<K, boolean> {
  const visible = value === null ? undefined : value[0] !== 0;
  if (values.get(key) === visible) return values;
  const next = new Map(values);
  if (visible === undefined) next.delete(key);
  else next.set(key, visible);
  return next;
}

type PoseListener = (posed: ReadonlySet<string>) => void;

/**
 * The mixer-pose listeners under each registry's provider. Written only by `useOnMixerPose`, which
 * adds a listener on mount and removes it on unmount.
 */
// eslint-disable-next-line no-restricted-syntax -- a listener list per provider, not a cache built on ask.
const poseListeners = new WeakMap<AnimatedValueRegistry, Set<PoseListener>>();

function poseListenersOf(registry: AnimatedValueRegistry): Set<PoseListener> {
  let listeners = poseListeners.get(registry);
  if (!listeners) {
    listeners = new Set();
    poseListeners.set(registry, listeners);
  }
  return listeners;
}

/**
 * The function a driver calls after its mixer has moved the scene's objects, with the uuids of the
 * objects its actions drive, so a listener skips a pose that moved nothing it reads. A pass that
 * reads the transforms drawn, such as the y-sort, listens instead of racing the mixer's frame.
 */
export function useAnnounceMixerPose(): PoseListener {
  const registry = useAnimatedValueRegistry();
  return useCallback(
    (posed) => {
      const listeners = poseListeners.get(registry);
      if (listeners) for (const listener of listeners) listener(posed);
    },
    [registry]
  );
}

/** Calls `listener` after each pose a driver's mixer writes. `listener` is read through a ref. */
export function useOnMixerPose(listener: PoseListener): void {
  const registry = useAnimatedValueRegistry();
  const listenerRef = useRef(listener);
  listenerRef.current = listener;
  useEffect(() => {
    const listeners = poseListenersOf(registry);
    const relay: PoseListener = (posed) => listenerRef.current(posed);
    listeners.add(relay);
    return () => {
      listeners.delete(relay);
    };
  }, [registry]);
}
