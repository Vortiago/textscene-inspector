/**
 * A material's `next_pass` chain: one extra surface draw per resolved link, in chain
 * order after its base, as `_geometry_instance_add_surface_with_material_chain` adds
 * the surface once for the start material and once per link of its
 * `while (material->next_pass.is_valid())` walk
 * (`render_forward_clustered.cpp:4183-4201`), starting from the effective surface
 * material and appending a valid overlay's chain after the whole surface chain
 * (`:4202-4241`). A link that reads the stencil draws nothing, because this canvas
 * requests no stencil buffer, and the walk continues past it; Godot refuses cycles at
 * the setter (`material.cpp:39-42`), so only a hand-written file can produce one, and
 * the visited set draws each material once.
 */

import {
  useCallback,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import * as THREE from 'three';
import type { ScopedReference } from '../../resources/reading';
import { NOTHING_DRAWN, nextPassStep, shadedPassOf } from './nextPassWalk';
import { extraDrawProps, useExtraDrawRef } from './extraDraw';
import { useDrawnGeometry } from './drawnGeometry';
import { drawnTag } from '../meshes/meshContent';
import type { SurfacePrimitive } from '../../resources/meshes/godotSurface';
import { useMaterial } from './useMaterial';
import { SurfaceMaterialSlot } from './SurfaceMaterialSlot';
import { surfaceAttach, surfaceSources } from './SurfaceMaterialSlots';
import { useOneSurfaceStartingMaterial } from './useOneSurfaceStartingMaterial';
import type { ShadowCastingEffects } from '../shadowCasting';
import { drawnUserData } from '../instanceUniforms/drawnUserData';
import { useInstanceUniformsOrNull } from '../visibilityRange/geometryInstance';
import { MaterialPass, MaterialSurface } from '../instanceUniforms/materialOrder';
import { OVERLAY_SURFACE } from '../../shaders/uniforms/materialOrder';
import { blendAtParentWeights } from '../../shaders/spatial/blendShapeWords';

/**
 * The element and bind props of a draw the base draws: `THREE.Points` for a points
 * surface, and a detached `THREE.SkinnedMesh` for a skinned one, as the skin matrices
 * stay in mesh space and the node's transform applies after them.
 *
 * @canonical The drawn element of a surface draw
 */
export function drawnElementOf(primitive: SurfacePrimitive, skeleton: THREE.Skeleton | null | undefined) {
  // Only a triangle surface skins: three has no skinned points or line segments.
  if (skeleton && primitive === 'triangles') {
    return { Drawn: 'skinnedMesh' as const, skin: { skeleton, bindMode: THREE.DetachedBindMode } };
  }
  return { Drawn: drawnTag(primitive), skin: {} };
}

/** What every chain draw shares with the base it covers. */
interface ChainDrawBase {
  /** What the base draws, so the chain draw draws it too. */
  primitive: SurfacePrimitive;
  /** The base is skinned, so a chain draw is skinned by the same skeleton. */
  skeleton?: THREE.Skeleton | null;
  /** The base blends shapes, so a chain draw blends them at the base's weights. */
  blendShapes?: boolean;
  /**
   * The node's `layers` mask, which a decal's and a reflection probe's masks filter on:
   * the chain draw carries the base's own, as Godot draws the same surface again.
   */
  godotLayers: number;
  /**
   * The base's shadow hooks. A chain draw casts nothing of its own, so only the colour
   * pair mounts, and SHADOWS_ONLY skips its draw like any other colour pass.
   */
  shadow: ShadowCastingEffects;
}

/** One extra draw of the base geometry at the base's one place, for a link or for the overlay. */
function ChainDraw({
  geometry,
  source,
  ordinal,
  attach,
  surfaceCount,
  primitive,
  skeleton,
  blendShapes,
  godotLayers,
  shadow,
}: {
  geometry: THREE.BufferGeometry;
  source: ScopedReference;
  ordinal: number;
  /** Where this link's slot attaches across the part's draw groups. */
  attach: string;
  /** The part's draw-group count, which sizes the invisible starting materials. */
  surfaceCount: number;
} & ChainDrawBase) {
  const startingMaterial = useOneSurfaceStartingMaterial(surfaceCount);
  const instanceUniforms = useInstanceUniformsOrNull();
  const extraDrawRef = useExtraDrawRef();
  const drawRef = useCallback(
    (object: THREE.Object3D | null) => {
      if (object && blendShapes) blendAtParentWeights(object);
      return extraDrawRef(object);
    },
    [extraDrawRef, blendShapes]
  );
  const { Drawn, skin } = drawnElementOf(primitive, skeleton);
  return (
    <Drawn
      {...skin}
      ref={drawRef}
      args={[geometry, startingMaterial]}
      geometry={geometry}
      {...extraDrawProps(ordinal)}
      intersectsFrustum={shadow.intersectsFrustum}
      onBeforeRender={shadow.onBeforeRender}
      onAfterRender={shadow.onAfterRender}
      userData={drawnUserData(godotLayers, instanceUniforms)}
    >
      <SurfaceMaterialSlot
        source={source}
        attach={attach}
        skinned={Drawn === 'skinnedMesh'}
        blendShapes={blendShapes}
      />
    </Drawn>
  );
}

/** The props every pass of a chain reads. */
type PassProps = {
  /** The pass material, resolved against the tables of the file that wrote it. */
  source: ScopedReference | undefined;
  /** The draw position: the surface's own draw is 0, each link its index. */
  ordinal: number;
  /** False for a starting pass, whose draw the part's surface slot mounts. */
  drawsSelf: boolean;
  /** Every source key from the starting material up to this pass, without its own. */
  visited: ReadonlySet<string>;
  /** The base geometry, read back from the base draw. */
  geometry: THREE.BufferGeometry | null;
  /** Where this pass's slot attaches across the part's draw groups. */
  attach: string;
  /** The part's draw-group count, which sizes the invisible starting materials. */
  surfaceCount: number;
  /**
   * Renders the pass's own draw when the owner's object is instanced or placed, the
   * plain surface mesh's draw being the default. The walk decides the pass's draw and
   * carries the continuation; the factory mounts only this one draw.
   */
  draw?: ChainDrawFactory;
  /** Reports the greatest walked position, so an overlay mounts one past it. */
  onOrdinal?: (ordinal: number) => void;
} & ChainDrawBase;

/**
 * What a chain draw site receives from the walk: the pass, and what it covers. The base
 * fields ride `PassProps`, narrowed here to what a drawn pass has: a resolved source,
 * its own ordinal, and the geometry non-null to draw.
 */
export type ChainDrawSpec = Omit<
  PassProps,
  'source' | 'ordinal' | 'drawsSelf' | 'visited' | 'geometry' | 'draw' | 'onOrdinal'
> & {
  source: ScopedReference;
  ordinal: number;
  geometry: THREE.BufferGeometry;
};

/** Renders one chain draw. The default mounts a plain draw of the shared geometry. */
export type ChainDrawFactory = (spec: ChainDrawSpec) => ReactNode;

const drawAtOnePlace: ChainDrawFactory = (spec) => <ChainDraw {...spec} />;

/**
 * One pass of a chain, recursive. The starting pass draws nothing of its own; every
 * deeper pass draws itself and resolves its own continuation, so the arrival mounts
 * the link when its file lands. A stencil-reading pass draws nothing and the walk
 * continues past it; a pass whose material already drew is cut, drawing each material
 * of a hand-written cycle once.
 */
function NextPassLink(props: PassProps) {
  const { source, ordinal, drawsSelf, visited, geometry, onOrdinal, draw } = props;
  const loaded = useMaterial(source);
  // Stable between loads: a re-render of an already-loaded link re-scans nothing.
  const loadedPass = useMemo(() => shadedPassOf(loaded), [loaded]);
  // One step until the pass changes, so the pass after it walks with one visited set.
  const step = useMemo(
    () => nextPassStep({ source, ordinal, visited }, loadedPass),
    [source, ordinal, visited, loadedPass]
  );
  // Reported in the layout pass, so the overlay's order moves past a loaded pass before paint.
  useLayoutEffect(() => {
    if (loaded.status !== 'absent') onOrdinal?.(ordinal);
  }, [loaded.status, ordinal, onOrdinal]);

  if (!source || step.fate === 'ends' || step.fate === 'waits') return null;
  const continuation = step.next && <NextPassLink {...props} {...step.next} drawsSelf />;
  if (!geometry) return null;
  const site: ChainDrawSpec = {
    source,
    ordinal,
    attach: props.attach,
    surfaceCount: props.surfaceCount,
    geometry,
    primitive: props.primitive,
    skeleton: props.skeleton,
    blendShapes: props.blendShapes,
    godotLayers: props.godotLayers,
    shadow: props.shadow,
  };
  return (
    <>
      {drawsSelf && <MaterialPass pass={ordinal}>{(draw ?? drawAtOnePlace)(site)}</MaterialPass>}
      {continuation}
    </>
  );
}

/**
 * `material_overlay` on one part: the part's geometry drawn once more with the overlay material,
 * then the overlay's own `next_pass` chain (`render_forward_clustered.cpp:4230-4239`). One draw,
 * not a material array entry: one material over a grouped geometry draws every surface.
 */
function OverlayPasses({ spec, draw }: { spec: ChainDrawSpec; draw?: ChainDrawFactory }) {
  return (
    <MaterialSurface surface={OVERLAY_SURFACE}>
      {/* Mounted before its file lands, so the slot draws its own placeholder, as a surface's does. */}
      {(draw ?? drawAtOnePlace)(spec)}
      <NextPassLink
        {...spec}
        drawsSelf={false}
        // The overlay drew at this order. Its own key lands in the set on recursion.
        visited={NOTHING_DRAWN}
        draw={draw}
      />
    </MaterialSurface>
  );
}

/**
 * One part's next_pass chain across all of its draw groups, plus the part's overlay, whose draw
 * lands one past the greatest ordinal any chain reached. Mounts nothing extra for a part whose
 * every group resolves to no chain and whose instance holds no overlay.
 */
export function NextPassChain({
  meshRef,
  geometry: ownGeometry,
  sources,
  surfaceIndices,
  overlay,
  overlayGeometry,
  draw,
  primitive,
  skeleton,
  blendShapes,
  godotLayers,
  shadow,
}: {
  /** The base draw, whose geometry every extra draw shares. */
  meshRef?: RefObject<THREE.Object3D | null>;
  /** The geometry every extra draw shares, where the owner holds it directly. */
  geometry?: THREE.BufferGeometry | null;
  /** The per-group starting materials, override applied. */
  sources: readonly (ScopedReference | undefined)[];
  /** Godot's index of each draw group's surface. Omitted, each group's own index. */
  surfaceIndices?: readonly number[];
  /** `material_overlay`, drawn at the ordinal one past the surface chains. Undefined for none. */
  overlay?: ScopedReference;
  /** The geometry the overlay fills, where the base draws a stand-in. Omitted, the base's own. */
  overlayGeometry?: THREE.BufferGeometry;
  /** Renders each pass's own draw when the owner's object is instanced or placed. */
  draw?: ChainDrawFactory;
  /** The base draws points, so the chain draws do too. */
  primitive: SurfacePrimitive;
  /** The skeleton that skins a skinned base's chain links, or null for an unskinned draw. */
  skeleton?: THREE.Skeleton | null;
  /** The base blends shapes, so its chain draws blend them too. */
  blendShapes?: boolean;
  /** The node's `layers` mask, which its chain draws carry for the decals and probes. */
  godotLayers: number;
  shadow: ShadowCastingEffects;
}) {
  // Owners that hold their geometry directly leave the read-back nothing to read: a
  // stable ref keeps the hook whole without one.
  const readBackRef = useRef<THREE.Object3D | null>(null);
  const readBack = useDrawnGeometry(meshRef ?? readBackRef);
  const geometry = ownGeometry !== undefined ? ownGeometry : readBack;
  const [reached, setReached] = useState(0);
  const onOrdinal = useCallback(
    (ordinal: number) => setReached((greatest) => Math.max(greatest, ordinal)),
    []
  );
  const groups = surfaceSources(sources);
  // The overlay waits for the base draw's geometry, so it never draws over a surface that draws nothing yet.
  const overlaid = geometry && (overlayGeometry ?? geometry);
  return (
    <>
      {groups.map((source, group) => (
        <MaterialSurface key={group} surface={surfaceIndices?.[group] ?? group}>
          <NextPassLink
            source={source}
            ordinal={0}
            drawsSelf={false}
            // The set holds only what has drawn: the starting pass's key lands when it recurses.
            visited={NOTHING_DRAWN}
            geometry={geometry}
            attach={surfaceAttach(group, groups.length)}
            surfaceCount={groups.length}
            draw={draw}
            onOrdinal={onOrdinal}
            primitive={primitive}
            skeleton={skeleton}
            blendShapes={blendShapes}
            godotLayers={godotLayers}
            shadow={shadow}
          />
        </MaterialSurface>
      ))}
      {overlay && overlaid && (
        <OverlayPasses
          draw={draw}
          spec={{
            source: overlay,
            ordinal: reached + 1,
            geometry: overlaid,
            attach: 'material',
            surfaceCount: 1,
            primitive,
            skeleton,
            blendShapes,
            godotLayers,
            shadow,
          }}
        />
      )}
    </>
  );
}
