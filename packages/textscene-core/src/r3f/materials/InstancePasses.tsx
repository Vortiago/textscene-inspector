/**
 * What a geometry instance adds to one surface draw of its leaf: `material_override` in place of
 * the surface's own material, the `next_pass` chain of whichever material draws, and
 * `material_overlay` with its own chain (`render_forward_clustered.cpp:4202-4241`). The base hands
 * them over (`useInstanceDraw`), so a leaf passes only what it draws.
 */

import { useEffect, useLayoutEffect, useMemo, type ReactNode, type RefObject } from 'react';
import type * as THREE from 'three';
import { useInstanceDraw } from '../visibilityRange/geometryInstance';
import type { ScopedReference } from '../../resources/reading';
import { drawnElementOf, NextPassChain } from './nextPass';
import { NodePoseContext } from './extraDraw';
import { setDrawPlace } from '../../shaders/pipeline/drawPlace';
import { SurfaceMaterialSlots, overriddenSources } from './SurfaceMaterialSlots';
import type { SurfacePrimitive } from '../../resources/meshes/godotSurface';

/** The draw a leaf mounts the passes in, which every extra draw copies. */
interface BaseDraw {
  /** The base draw, whose geometry every extra draw shares, but for an overlay with an `overlayGeometry`. */
  meshRef: RefObject<THREE.Object3D | null>;
  /** What the base draws, so every extra draw draws it too. */
  primitive?: SurfacePrimitive;
  /** The skeleton that skins the base, or null for an unskinned draw. */
  skeleton?: THREE.Skeleton | null;
  /** The base draw's surface holds blend shapes, which its weights mix in. */
  blendShapes?: boolean;
  /**
   * The object a node billboard or `fixed_size` of the leaf moves, at or above the base draw. The
   * extra draws then stay at the node's own pose (`extraDraw.ts`). Omitted, nothing moves it.
   */
  posedRef?: RefObject<THREE.Object3D | null>;
  /**
   * The geometry `material_overlay` fills, where the base draw holds another: the mesh Godot holds
   * for a leaf whose own material draws a stand-in. Omitted, the overlay shares the base draw's.
   */
  overlayGeometry?: THREE.BufferGeometry;
}

interface InstancePassesProps extends BaseDraw {
  /** The material of each draw group, before `material_override`. A leaf that builds its own omits it. */
  sources?: readonly (ScopedReference | undefined)[];
  /** Godot's index of each draw group's surface. Omitted, each group's own index. */
  surfaceIndices?: readonly number[];
  /** The material a leaf builds itself, as an element to mount while no `material_override` stands. */
  ownMaterial?: ReactNode;
}

/** The one draw group of a leaf that builds its own material. */
const ONE_SURFACE: readonly undefined[] = [undefined];

/** A material the leaf builds itself holds no `next_pass`. */
const NO_CHAIN: readonly ScopedReference[] = [];

/** Mounts inside the base draw: the material slot of each draw group, each slot's chain, and the overlay. */
export function InstancePasses(props: InstancePassesProps) {
  const {
    meshRef,
    primitive = 'triangles',
    skeleton,
    blendShapes,
    posedRef,
    ownMaterial,
    overlayGeometry,
    surfaceIndices,
  } = props;
  const { override, overlay, shadow, layers, instance } = useInstanceDraw();
  const nodePose = useMemo(() => (posedRef ? { instance, posedRef } : null), [instance, posedRef]);
  const basePlace = useMemo(() => ({ pass: 0, surfaceIndices }), [surfaceIndices]);
  // No dependencies: a rebuilt draw is a new object, and the first one's ref lands after the layout pass.
  const placeBase = () => setDrawPlace(meshRef.current, basePlace);
  useLayoutEffect(placeBase);
  useEffect(placeBase);
  const drawsOwnMaterial = props.sources === undefined && !override;
  if (drawsOwnMaterial && !overlay) return ownMaterial;
  const sources = overriddenSources(props.sources ?? ONE_SURFACE, override);
  return (
    <NodePoseContext.Provider value={nodePose}>
      {drawsOwnMaterial ? (
        ownMaterial
      ) : (
        <SurfaceMaterialSlots
          sources={sources}
          surfaceIndices={surfaceIndices}
          skinned={drawnElementOf(primitive, skeleton).Drawn === 'skinnedMesh'}
          blendShapes={blendShapes}
        />
      )}
      <NextPassChain
        meshRef={meshRef}
        sources={drawsOwnMaterial ? NO_CHAIN : sources}
        surfaceIndices={surfaceIndices}
        primitive={primitive}
        skeleton={skeleton}
        blendShapes={blendShapes}
        godotLayers={layers}
        shadow={shadow}
        overlay={overlay}
        overlayGeometry={overlayGeometry}
      />
    </NodePoseContext.Provider>
  );
}
