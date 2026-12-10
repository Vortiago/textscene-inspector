import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { animatedValueKey, rgbaOf, useAnimatedValueRegistry } from '../contexts/AnimatedValueContext';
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
  const registry = useAnimatedValueRegistry();
  const [pushed, setPushed] = useState(NO_PUSHED_MODULATES);
  const pathsKey = paths.join('\n');
  useEffect(() => {
    const listening = pathsKey === '' ? [] : pathsKey.split('\n');
    const unsubscribes = listening.map((path) =>
      // eslint-disable-next-line state/no-frame-handoff -- frame-late until the per-frame React state issue moves it to a ref
      registry.subscribe(animatedValueKey(path, 'modulate'), (tuple) =>
        setPushed((before) => withPushed(before, path, tuple === null ? null : rgbaOf(tuple)))
      )
    );
    return () => {
      unsubscribes.forEach((unsubscribe) => unsubscribe());
      setPushed(NO_PUSHED_MODULATES);
    };
  }, [registry, pathsKey]);
  return pushed;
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
