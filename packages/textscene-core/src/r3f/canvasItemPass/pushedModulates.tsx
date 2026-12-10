import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  animatedValueKey,
  nodePathOfKey,
  rgbaOf,
  useAnimatedValueRegistry,
} from '../contexts/AnimatedValueContext';
import { usePushedFold } from '../contexts/pushStore';
import type { Rgba } from '../../godot/math/math';
import { multiplyModulate } from '../canvasItemModulate';
import {
  CHAIN_START,
  handedDownCull,
  type CanvasItemPassResult,
  type InheritedCanvasItemState,
} from './canvasItemPass';

/** The modulates an AnimationPlayer pushes on the items above a subtree, by live path. */
export type PushedModulates = ReadonlyMap<string, Rgba>;

const NO_PUSHED_MODULATES: PushedModulates = new Map();

const PushedModulatesContext = createContext<PushedModulates>(NO_PUSHED_MODULATES);
PushedModulatesContext.displayName = 'PushedModulatesContext';

export function usePushedModulates(): PushedModulates {
  return useContext(PushedModulatesContext);
}

/** Hands a subtree the pushed modulates above it, with `modulate` at `path` where one is pushed. */
export function PushedModulatesProvider(props: {
  path: string | null;
  modulate: Rgba | null;
  children: ReactNode;
}) {
  const { path, modulate, children } = props;
  const above = usePushedModulates();
  const value = useMemo(
    () => (path === null || modulate === null ? above : new Map(above).set(path, modulate)),
    [above, path, modulate]
  );
  return <PushedModulatesContext.Provider value={value}>{children}</PushedModulatesContext.Provider>;
}

/** The modulates pushed on the items at `paths`, for a reader outside their React subtree. */
export function usePushedModulatesAt(paths: readonly string[]): PushedModulates {
  const keys = paths.map((path) => animatedValueKey(path, 'modulate'));
  return usePushedFold(
    useAnimatedValueRegistry(),
    keys,
    (before, key, tuple: readonly number[] | null) =>
      withPushed(before, nodePathOfKey(key), tuple === null ? null : rgbaOf(tuple)),
    NO_PUSHED_MODULATES
  );
}

function withPushed(before: PushedModulates, path: string, modulate: Rgba | null): PushedModulates {
  if (modulate === null && !before.has(path)) return before;
  const after = new Map(before);
  if (modulate === null) after.delete(path);
  else after.set(path, modulate);
  return after.size === 0 ? NO_PUSHED_MODULATES : after;
}

/** What `giver` hands down with its pushed modulates and cull folded in (renderer_canvas_cull.cpp:326). */
export function withPushedModulates(
  results: ReadonlyMap<string, CanvasItemPassResult>,
  giver: string | null,
  inherited: InheritedCanvasItemState,
  pushed: PushedModulates
): InheritedCanvasItemState {
  if (pushed.size === 0) return inherited;
  const chain: CanvasItemPassResult[] = [];
  const paths: string[] = [];
  for (let at = giver; at !== null;) {
    const item = results.get(at);
    if (!item) break;
    chain.push(item);
    paths.push(at);
    at = item.parent;
  }
  if (!paths.some((at) => pushed.has(at))) return inherited;
  type Folded = Pick<InheritedCanvasItemState, 'modulate' | 'cullAlpha' | 'isCulled' | 'sortsY'>;
  const folded = chain.reduceRight<Folded>((above, item, index) => {
    const own = pushed.get(paths[index]!) ?? item.fields.modulate;
    const cull = handedDownCull(above, { modulate: own, ySortEnabled: item.fields.ySortEnabled });
    return { modulate: multiplyModulate(above.modulate, own), ...cull };
  }, CHAIN_START);
  return { ...inherited, ...folded };
}
