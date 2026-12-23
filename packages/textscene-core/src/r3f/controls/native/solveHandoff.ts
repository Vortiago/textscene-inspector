import { vector2Equals, type Vector2 } from '../../../godot/math/vector';
import type { NativeTheme } from './nativeTheme';
import type { ShareNode } from './solveTree';

export type { ShareNode };

/** One computation on a {@link ShareNode}, called by a slice's solver and by its painter. */
// No `SolveContext`: `combinedMinimumSize` and `tentativeRect` differ between the
// passes a `registerSizeDependentMinimum` type forces, and the `measureText`
// readiness gate differs between solve and paint, so it stays in the solver wrapper.
type Share<T> = (n: ShareNode, theme: NativeTheme) => T;

/** Written only by `withSharesOf`. */
// eslint-disable-next-line no-restricted-syntax -- The caller gives the original, so no build can find it.
const originals = new WeakMap<ShareNode, ShareNode>();

function originalOf(n: ShareNode): ShareNode {
  return originals.get(n) ?? n;
}

/** @canonical `copy`, which reads the shares of `n`, for a copy that differs from `n` in no field of a `ShareNode` */
export function withSharesOf<N extends ShareNode>(n: ShareNode, copy: N): N {
  originals.set(copy, originalOf(n));
  return copy;
}

/** Boxed so a share whose value is `undefined`/`null` is still a cache hit. */
interface Memoised<T> {
  readonly value: T;
}

/**
 * Declares a share: `compute` runs at most once per `(node, theme)` pair, so the
 * solver and the painter cannot disagree. Both maps are weak, so a discarded
 * generation's nodes and a replaced theme take their entries with them.
 */
// Node identity is a sound key: `useBuildSolveTree` rebuilds the forest on every scene,
// texture, resource, theme or font arrival, and on each settle of a font that its solve or its
// painters read while it loaded (`text/settledFonts.ts`).
// A `SolveNode` survives a theme change, so the key needs the theme too.
export function defineShare<T>(compute: Share<T>): Share<T> {
  // Theme identity is stable: `nativeTheme` builds one theme per scale.
  const byNode = new WeakMap<ShareNode, WeakMap<NativeTheme, Memoised<T>>>();
  return (n, theme) => {
    const original = originalOf(n);
    let byTheme = byNode.get(original);
    if (!byTheme) {
      byTheme = new WeakMap<NativeTheme, Memoised<T>>();
      byNode.set(original, byTheme);
    }
    const hit = byTheme.get(theme);
    if (hit) return hit.value;
    const value = compute(n, theme);
    byTheme.set(theme, { value });
    return value;
  };
}

/** One layout of a node at a size, called by a slice's solver and by its painter. */
export type RectShare<T> = (n: ShareNode, size: Vector2, theme: NativeTheme) => T;

/** One layout of a node at a width, `undefined` before a pass gives the node one. */
export type WidthShare<T> = (n: ShareNode, widthPx: number | undefined, theme: NativeTheme) => T;

/** The extent that the last solve pass read, and the final one, which the painter asks for too. */
const KEPT_EXTENTS = 2;

/** Declares a share that keeps the values of the last {@link KEPT_EXTENTS} extents. */
function defineExtentShare<E, T>(
  areEqual: (a: E, b: E) => boolean,
  compute: (n: ShareNode, extent: E, theme: NativeTheme) => T
): (n: ShareNode, extent: E, theme: NativeTheme) => T {
  const entriesOf = defineShare((): { extent: E; value: T }[] => []);
  return (n, extent, theme) => {
    const entries = entriesOf(n, theme);
    const hitAt = entries.findIndex((entry) => areEqual(entry.extent, extent));
    if (hitAt >= 0) {
      const [hit] = entries.splice(hitAt, 1);
      entries.push(hit!);
      return hit!.value;
    }
    const value = compute(n, extent, theme);
    entries.push({ extent, value });
    if (entries.length > KEPT_EXTENTS) entries.shift();
    return value;
  };
}

/** Declares a rect share. It gets no `SolveContext`, for the reason {@link Share} gives. */
export function defineRectShare<T>(compute: RectShare<T>): RectShare<T> {
  const share = defineExtentShare(vector2Equals, compute);
  // A copy: the caller may write its own size later.
  return (n, { x, y }, theme) => share(n, { x, y }, theme);
}

/** @canonical Declare a layout that a solver and a painter share for each width of a node */
export function defineWidthShare<T>(compute: WidthShare<T>): WidthShare<T> {
  return defineExtentShare(Object.is, compute);
}

/** Marks a sealed value and names the channel that sealed it. Not exported: the token is the proof, so nothing outside this module forges one. */
const SEALED = Symbol('solveHandoff.sealed');

interface Sealed<T> {
  readonly [SEALED]: object;
  readonly value: T;
}

declare const SEALED_BRAND: unique symbol;

/**
 * A value some channel sealed, as every hop between the producer and the
 * painter sees it (`ContainerLayoutResult.meta`, `SolvedControl.meta`,
 * `NativeControlComponentProps.meta`). Opaque: only {@link Channel.seal}
 * produces one, so neither a producer nor a painter test passes a raw object.
 */
export interface SealedHandoff {
  readonly [SEALED_BRAND]: never;
}

/**
 * A value the producing slice seals onto `ContainerLayoutResult.meta` and its
 * painter opens. Reference equality on the channel proves provenance, which a
 * shape guard cannot: a props literal of the right shape passes it.
 */
export interface Channel<T> {
  /** Diagnostics only: provenance is the channel object, never this string. */
  readonly label: string;
  /** Wraps `value` for `ContainerLayoutResult.meta`. */
  seal(value: T): SealedHandoff;
  /**
   * Unwraps a value this channel sealed, or `undefined` for anything else.
   * Never throws: the walker passes `solvedEntry?.meta` and degrades a mismatched
   * tree and solved pair to a zero rect (`ControlCanvasWalker.tsx:209-211,338`).
   */
  open(sealed: unknown): T | undefined;
}

export function defineChannel<T>(label: string): Channel<T> {
  const token = { label };
  return {
    label,
    // The one cast in this module: `SealedHandoff` is opaque by design, so the
    // real wrapper can only enter the type here.
    seal: (value) => ({ [SEALED]: token, value }) satisfies Sealed<T> as unknown as SealedHandoff,
    open: (sealed) => {
      if (typeof sealed !== 'object' || sealed === null) return undefined;
      const candidate = sealed as Partial<Sealed<T>>;
      if (candidate[SEALED] !== token) return undefined;
      return candidate.value;
    },
  };
}
