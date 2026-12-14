/**
 * `<ShadowCasterStage>`: the occluder registry, and the world-space snapshot of its local segments
 * that every shadowed light reads. Flattening once here, not in each light, saves one flatten per
 * light per frame.
 */

import { useViewQuality } from '../viewShow/ViewShowContext';
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useShadowSampler } from '../world2D/canvasFrameSequence';
import {
  NoShadowCasterRegistry,
  ShadowCasterProvider,
  worldShadowCasters,
  type ShadowCasterRegistry,
  type WorldShadowCaster,
} from './shadowCasterRegistry';
import { createCasterMotionWatch } from './shadowCasterMotion';
import type { Quad2 } from './shadowCasterEdges';

const NO_CASTERS: readonly WorldShadowCaster[] = [];

const WorldShadowCasterContext = createContext<readonly WorldShadowCaster[]>(NO_CASTERS);

/**
 * Every visible occluder in world space as of the last frame, unfiltered: a light narrows it with
 * its own `shadow_item_cull_mask`. Empty outside a stage, so a light there casts nothing.
 */
function useWorldShadowCasters(): readonly WorldShadowCaster[] {
  return useContext(WorldShadowCasterContext);
}

/**
 * The occluders a shadowed light sees: every caster whose `light_mask` meets the light's
 * `shadow_item_cull_mask`, the one test both `light_update_shadow` and
 * `light_update_directional_shadow` apply per occluder. Empty while the light casts no shadow.
 */
export function useLightShadowCasters(
  shadowEnabled: boolean,
  shadowItemCullMask: number
): readonly WorldShadowCaster[] {
  const allCasters = useWorldShadowCasters();
  return useMemo(
    () =>
      shadowEnabled
        ? allCasters.filter((caster) => (caster.occluderLightMask & shadowItemCullMask) !== 0)
        : NO_CASTERS,
    [shadowEnabled, allCasters, shadowItemCullMask]
  );
}

/**
 * Exact equality, coordinate by coordinate. The bounds count too: a turned local polygon under a
 * counter-turned transform keeps its world segments but moves its bounds.
 */
function sameWorldCasters(a: readonly WorldShadowCaster[], b: readonly WorldShadowCaster[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const one = a[i]!;
    const other = b[i]!;
    if (one.cullMode !== other.cullMode) return false;
    if (one.occluderLightMask !== other.occluderLightMask) return false;
    if (!sameQuad(one.bounds, other.bounds)) return false;
    const left = one.segments;
    const right = other.segments;
    if (left.length !== right.length) return false;
    for (let j = 0; j < left.length; j += 1) {
      if (left[j] !== right[j]) return false;
    }
  }
  return true;
}

function sameQuad(a: Quad2, b: Quad2): boolean {
  return a.every((corner, i) => corner.x === b[i]!.x && corner.y === b[i]!.y);
}

/** The registry is the light pass's, which reads the casters again for each render's shadow atlas. */
export function ShadowCasterStage({
  registry,
  children,
}: {
  registry: ShadowCasterRegistry;
  children: ReactNode;
}) {
  const { shadows } = useViewQuality();
  const [casters, setCasters] = useState<readonly WorldShadowCaster[]>(NO_CASTERS);
  // What the context already holds. Comparing against state inside the setter
  // would make the sample itself part of an updater React may replay.
  const published = useRef(casters);
  const motion = useMemo(createCasterMotionWatch, []);

  const sample = useCallback(() => {
    // Inputs first: a still scene stops here, before the flatten allocates per occluder.
    if (!shadows || !motion.changed(registry)) return;
    const next = worldShadowCasters(registry);
    if (sameWorldCasters(published.current, next)) return;
    published.current = next;
    setCasters(next);
  }, [registry, motion, shadows]);

  // An occluder registers in a passive effect, so the version it bumps is what
  // brings this component back for the layout pass that can finally see it.
  const version = useSyncExternalStore(registry.subscribe, registry.version);
  // A world matrix is no React value: nothing re-renders when an AnimationPlayer moves an occluder.
  // The layout effect covers mount and React changes, since `updateWorldMatrix` needs only the
  // committed local matrices. The canvas's shadow sampling step covers the rest. State changes only
  // when the numbers do.
  useLayoutEffect(sample, [sample, version]);
  useShadowSampler(sample);

  return (
    <ShadowCasterProvider registry={registry}>
      <WorldShadowCasterContext.Provider value={shadows ? casters : NO_CASTERS}>
        {children}
      </WorldShadowCasterContext.Provider>
    </ShadowCasterProvider>
  );
}

/** Hides the enclosing stage: an occluder inside reaches no light, and a light inside sees none. */
export function NoShadowCasters({ children }: { children: ReactNode }) {
  return (
    <NoShadowCasterRegistry>
      <WorldShadowCasterContext.Provider value={NO_CASTERS}>{children}</WorldShadowCasterContext.Provider>
    </NoShadowCasterRegistry>
  );
}
