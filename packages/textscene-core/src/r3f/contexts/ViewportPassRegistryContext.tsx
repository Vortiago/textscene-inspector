/**
 * One `useFrame` runs every offscreen viewport pass, in Godot's order (`../../nodes/viewport/passOrder.ts`).
 * R3F runs default-priority subscribers in mount order, parent first, which is not that order. The
 * registrant supplies `dependsOn`, and the dispatcher each viewport's place in tree order: the
 * orchestrator never inspects scene content. A pass with a `gate` renders by its update mode, as
 * Godot's `draw_viewports` decides (`renderer_viewport.cpp:769-813`).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as logger from '@textscene/utils/logger';
import { perObject } from '@textscene/utils/perObject';
import { orderViewportPasses, type ViewportPassCycle } from '../../nodes/viewport/passOrder.js';
import {
  GateClock,
  renderingPassIds,
  type GatedPass,
  type GateFrame,
  type PassGate,
} from '../viewportRender/renderGate.js';
import type { Renderer } from '../../shaders/preprocessor/renderingMethod.js';
import { useProjectRenderer } from '../hooks/useProjectRenderer.js';
import { useOptionalHierarchy } from './HierarchyContext.js';
import { isFirstLoadHeld } from '../firstLoad/firstLoadGate.js';
import { useTreeOrder, type TreeOrder } from './TreeOrderContext.js';
import { useSceneAssetsSettled } from '../useSceneAssetsSettled.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import { usePreviewVisible } from './PreviewVisibilityContext.js';
import { TiledUploadContext } from '../tiledUpload/TiledUploadContext.js';
import { useViewWork } from '../../resources/ResourceLoaderContext.js';
import { AnimatedTextureContext } from '../../resources/textures/animatedtexture/context.js';
import { updateTextureAtlases, useTextureAtlasFrame } from '../textureAtlas/updateTextureAtlases.js';
import { createExternalStore, type ExternalStore } from '@textscene/utils/externalStore';
import { useExternalStoreSelection, useExternalStoreValue } from '@textscene/utils/useExternalStore';

export interface ViewportPass {
  /** ids (dispatcher-absolute node paths) of the viewports nested one level down, in tree order. */
  dependsOn: readonly string[];
  /** Perform this frame's offscreen render. Never called while this pass sits in a cycle. */
  render: () => void;
  /** What decides whether the pass renders. A pass without one renders every frame. */
  gate?: PassGate;
}

/** Publishes a pass at `path` and returns the cleanup. */
type RegisterViewportPass = (path: string, pass: ViewportPass) => () => void;

interface PassRegistryState {
  passes: ReadonlyMap<string, ViewportPass>;
  /** Each placed viewport node's place in tree order, by path. */
  treeOrders: ReadonlyMap<string, TreeOrder>;
  order: readonly string[];
  cycles: ReadonlyMap<string, ViewportPassCycle>;
}

const EMPTY_STATE: PassRegistryState = registryState(new Map(), new Map());

/** Without a provider, a registration sets nothing and no pass is ever driven. */
const NO_PROVIDER: ExternalStore<PassRegistryState> = {
  get: () => EMPTY_STATE,
  set: () => {},
  subscribe: () => () => {},
};

/**
 * Written only by `registerPass` and `placeViewport`, through a provider's own store. A store, not a context value,
 * since every Texture2D slot reads its cycles and a registration re-renders only the readers of
 * a cycle it changes.
 */
const StateContext = createContext<ExternalStore<PassRegistryState>>(NO_PROVIDER);
StateContext.displayName = 'ViewportPassStateContext';

/** Stable publisher, for a `<SubViewport>`-style offscreen pass. */
export function useRegisterViewportPass(): RegisterViewportPass {
  const state = useContext(StateContext);
  return useCallback<RegisterViewportPass>((path, pass) => registerPass(state, path, pass), [state]);
}

/** Sets `pass` at `path` in `state`, with the order and cycles it leads to, and returns the cleanup. */
function registerPass(state: ExternalStore<PassRegistryState>, path: string, pass: ViewportPass): () => void {
  if (state === NO_PROVIDER) return () => {};
  setPasses(state, new Map(state.get().passes).set(path, pass));
  return () => {
    // Only this exact pass, so a remount that re-registered first survives.
    if (state.get().passes.get(path) !== pass) return;
    const next = new Map(state.get().passes);
    next.delete(path);
    setPasses(state, next);
  };
}

function setPasses(state: ExternalStore<PassRegistryState>, passes: ReadonlyMap<string, ViewportPass>): void {
  const { treeOrders, cycles } = state.get();
  state.set(registryState(passes, treeOrders, cycles));
}

/**
 * How many mounted callers place each path, for each provider's store. Written only by
 * `placeViewport`. A path's count clears when its last caller unmounts.
 */
const placementCountsOf = perObject((_state: ExternalStore<PassRegistryState>) => new Map<string, number>());

/**
 * Places the viewport node at `path` at the caller's place in tree order, for as long as the caller
 * is mounted, or places nothing for a null path. Both canvases may place one node, at one place.
 */
export function usePlaceViewport(path: string | null): void {
  const state = useContext(StateContext);
  // By value: a provider may build an equal order on every render.
  const treeOrderKey = useTreeOrder().join(',');
  useEffect(
    () => (path === null ? undefined : placeViewport(state, path, treeOrderOfKey(treeOrderKey))),
    [state, path, treeOrderKey]
  );
}

function treeOrderOfKey(key: string): TreeOrder {
  return key === '' ? [] : key.split(',').map(Number);
}

/**
 * Adds one placement of `path` at `treeOrder` to `state`, and returns the cleanup that removes it.
 * Only the first placement and the last removal change the state, so a second canvas sorts nothing.
 */
function placeViewport(
  state: ExternalStore<PassRegistryState>,
  path: string,
  treeOrder: TreeOrder
): () => void {
  if (state === NO_PROVIDER) return () => {};
  const counts = placementCountsOf(state);
  const count = counts.get(path) ?? 0;
  counts.set(path, count + 1);
  if (count === 0) setTreeOrders(state, new Map(state.get().treeOrders).set(path, treeOrder));
  return () => {
    const left = counts.get(path)! - 1;
    if (left > 0) {
      counts.set(path, left);
      return;
    }
    counts.delete(path);
    const next = new Map(state.get().treeOrders);
    next.delete(path);
    setTreeOrders(state, next);
  };
}

function setTreeOrders(
  state: ExternalStore<PassRegistryState>,
  treeOrders: ReadonlyMap<string, TreeOrder>
): void {
  const { passes, cycles } = state.get();
  state.set(registryState(passes, treeOrders, cycles));
}

/** The state for `passes`. A cycle equal to one in `previous` stays that object, so its readers keep it. */
function registryState(
  passes: ReadonlyMap<string, ViewportPass>,
  treeOrders: ReadonlyMap<string, TreeOrder>,
  previous: ReadonlyMap<string, ViewportPassCycle> = new Map()
): PassRegistryState {
  const result = orderViewportPasses(
    [...passes].map(([id, pass]) => ({
      id,
      dependsOn: pass.dependsOn,
      treeOrder: treeOrders.get(id) ?? null,
    }))
  );
  const cycles = new Map<string, ViewportPassCycle>();
  for (const cycle of result.cycles) {
    const kept = previous.get(cycle.sampler);
    cycles.set(cycle.sampler, kept && isSameCycle(kept, cycle) ? kept : cycle);
  }
  const isUnchanged = cycles.size === previous.size && [...cycles].every(([id, c]) => previous.get(id) === c);
  return { passes, treeOrders, order: result.order, cycles: isUnchanged ? previous : cycles };
}

function isSameCycle(a: ViewportPassCycle, b: ViewportPassCycle): boolean {
  return a.path.length === b.path.length && a.path.every((id, i) => id === b.path[i]);
}

/**
 * The cycle that blocks the pass at `path`, or null. A pass in a cycle is never
 * driven and its target keeps its last frame, so a surface that samples it
 * shows its own placeholder instead. A reader of no path never re-renders.
 */
export function useViewportPassCycle(path: string | null): ViewportPassCycle | null {
  return useExternalStoreSelection(useContext(StateContext), ({ cycles }) =>
    path === null ? null : (cycles.get(path) ?? null)
  );
}

/** An order-independent key for a cycle set, so each set warns once. */
function cycleSetKey(cycles: readonly ViewportPassCycle[]): string {
  return cycles
    .map((c) => c.sampler)
    .sort()
    .join('|');
}

export function ViewportPassProvider({ children }: { children: ReactNode }) {
  const [state] = useState(() => createExternalStore(EMPTY_STATE));
  useCycleWarnings(state);
  return <StateContext.Provider value={state}>{children}</StateContext.Provider>;
}

/** Warns once for each set of cycles the registry holds. */
function useCycleWarnings(state: ExternalStore<PassRegistryState>): void {
  const cycles = useExternalStoreSelection(state, (registry) => registry.cycles);
  const lastWarnedKey = useRef<string>('');
  useEffect(() => {
    const cycleList = [...cycles.values()];
    const key = cycleSetKey(cycleList);
    if (key === lastWarnedKey.current) return;
    lastWarnedKey.current = key;
    for (const cycle of cycleList) {
      logger.warn(
        `[Viewport] pass cycle detected at ${cycle.sampler} — never rendered: ${cycle.path.join(' -> ')}`
      );
    }
  }, [cycles]);
}

/**
 * Mounted in each `<Canvas>` that hosts offscreen passes, under one provider,
 * so a pass drives from whichever canvas is mounted. Default priority runs
 * before R3F's automatic main render, which fills every target first. Another
 * priority would turn that render off. The texture atlases rebuild once a frame,
 * before the passes, as Godot's do (`updateTextureAtlases`), with or without a pass.
 */
export function ViewportPassOrchestrator(): null {
  const { passes, order, cycles } = useExternalStoreValue(useContext(StateContext));
  const players = useContext(AnimatedTextureContext);
  const queue = useContext(TiledUploadContext);
  const work = useViewWork();
  const uploads = useMemo(() => (queue ? { queue, work } : undefined), [queue, work]);
  const visible = usePreviewVisible();
  const resumed = useRef(false);
  useLayoutEffect(() => {
    if (!visible) resumed.current = true;
  }, [visible]);
  const frameloop = useThree((state) => state.frameloop);
  const invalidate = useThree((state) => state.invalidate);
  const canvas = useThree((state) => state.gl.domElement);
  useTextureAtlasFrame();
  const sceneGraph = useOptionalHierarchy()?.sceneGraph ?? null;
  const isLoaded = useSceneAssetsSettled();
  useEffect(() => {
    if (!players || !visible || frameloop !== 'demand') return undefined;
    const wake = () => {
      if (players.mounted.get().length) invalidate();
    };
    wake();
    const release = players.mounted.subscribe(wake);
    canvas.addEventListener('webglcontextrestored', wake);
    return () => {
      release();
      canvas.removeEventListener('webglcontextrestored', wake);
      players.cancelWakeup();
    };
  }, [players, visible, frameloop, invalidate, isLoaded, canvas]);
  const clock = useGateClock(sceneGraph, useProjectRenderer());
  const gated = useMemo(() => gatedPassesOf(passes), [passes]);
  useEffect(() => clock.prune((id) => passes.has(id)), [clock, passes]);

  const renderPasses = useCallback(
    (frame: GateFrame) => {
      const rendering = renderingPassIds(gated, frame);
      for (let i = 0; i < order.length; i++) {
        const id = order[i]!;
        const pass = passes.get(id);
        if (!pass || cycles.has(id)) continue;
        if (pass.gate && !rendering.has(id)) continue;
        pass.render();
        clock.spend(id);
      }
    },
    [gated, order, passes, cycles, clock]
  );
  useFrame(({ gl }, delta) => {
    const elapsed = visible && !resumed.current ? delta : 0;
    if (visible) resumed.current = false;
    players?.draw(
      gl,
      elapsed,
      visible && isLoaded,
      visible && frameloop === 'demand' ? invalidate : undefined,
      uploads
    );
    updateTextureAtlases(gl.capabilities.maxTextureSize);
    // A held view has not finished loading, so its first drawn frame is the clock's frame 1.
    const isHeld = isFirstLoadHeld(gl);
    const frame = clock.begin(isLoaded && !isHeld);
    if (order.length === 0) return;
    if (!isHeld) withFrameStep(gl, 'SubViewports', renderPasses, frame);
    passes.forEach(markIfSampled, clock);
  });

  return null;
}

/** A new parse and another renderer load the scene anew, so the count starts over on an unloaded frame. */
function useGateClock(sceneGraph: unknown, renderer: Renderer): GateClock {
  const [current, setCurrent] = useState(() => ({ sceneGraph, renderer, clock: new GateClock() }));
  if (current.sceneGraph === sceneGraph && current.renderer === renderer) return current.clock;
  const next = { sceneGraph, renderer, clock: new GateClock(true) };
  setCurrent(next);
  return next.clock;
}

function gatedPassesOf(passes: ReadonlyMap<string, ViewportPass>): GatedPass[] {
  const gated: GatedPass[] = [];
  for (const [id, { gate }] of passes) {
    if (gate)
      gated.push({ id, updateMode: gate.updateMode, enclosingId: gate.enclosingPath, state: gate.state });
  }
  return gated;
}

function markIfSampled(this: GateClock, { gate }: ViewportPass, id: string): void {
  if (gate?.isSampled()) this.mark(id);
}
