/**
 * One surface's material, textures and all, or the magenta placeholder when a texture
 * never draws. Godot binds a material per surface, so texture resolution lives in a
 * component rendered once per surface, which keeps `useResource` one call per component
 * for any surface count.
 */

import { useContext, useEffect, useMemo } from 'react';
import { cpuSkinnedTrailSource, CpuSkinnedTrailsContext } from './cpuSkinnedTrails';
import { MISSING_TEXTURE_MATERIAL } from '../../resources/materials/standardmaterial3d/materialBag';
import { drawnBag, materialBagElement, StandardMaterialSlot } from './StandardMaterialSlot';
import { pointDrawOf, type ListedSurface } from './godotPoint';
import { particleDrawOf, type ParticleProgram } from './godotParticles';
import type { ScopedReference } from '../../resources/reading';
import { useShadedSurfaceMaterial } from './useSurfaceMaterial';
import { SpatialShaderSlot } from '../spatialShader/SpatialShaderSlot';
import { FadedMaterials } from './FadedMaterials';
import { warnUndrawnShader, type UndrawnShaderSurface } from './useMaterial';
import type { MaterialAttach } from './swappedMaterials';
import type { MultiMeshFormat } from '../../godot/scene/multiMesh.js';

interface SurfaceMaterialSlotProps {
  /** The material this surface renders with; undefined = the renderer's default. */
  source: ScopedReference | undefined;
  /** R3F attach key: `material` for a single surface, `material-N` for many (`surfaceAttach`). */
  attach?: string;
  /**
   * The surface draws points or line segments, placed so: its material also sizes each point, and
   * declares the instance matrix at instances. Undefined for triangles.
   */
  listed?: ListedSurface;
  /** The surface draws a particle emitter's instances: the patch that colours them and cuts the flipbook frame. */
  particles?: ParticleProgram;
  /** The draw the surface is: `mesh`, which a spatial shader draws on, or the draw it falls back on. */
  drawnOn: ShaderSurface;
  /** The rows of the MultiMesh the surface draws the instances of, none for a plain instance. */
  multiMesh?: MultiMeshFormat;
  /** The surface is a `THREE.SkinnedMesh`'s, whose skeleton moves its vertices. */
  skinned?: boolean;
}

/** What draws a surface, as a spatial shader's fallback warning names it. */
export type ShaderSurface = 'mesh' | UndrawnShaderSurface;

/** Godot's default surface for no usable material (ADR-0041), magenta for a texture that never draws. */
export function SurfaceMaterialSlot({
  source,
  attach,
  listed,
  particles,
  drawnOn,
  multiMesh,
  skinned,
}: SurfaceMaterialSlotProps) {
  const { scalars, bags, shader, shaded: ownShaded } = useShadedSurfaceMaterial(source);
  const isCpuSkinnedTrail = useContext(CpuSkinnedTrailsContext);
  const shaded = ownShaded && isCpuSkinnedTrail ? cpuSkinnedTrailSource(ownShaded) : ownShaded;
  // Primitive and placement are strings: `listed` is a new object each render.
  const primitive = listed?.primitive;
  const placement = listed?.placement;
  const pointDraw = useMemo(
    () => (primitive === 'points' && placement ? pointDrawOf(scalars, placement) : undefined),
    [primitive, placement, scalars]
  );
  const particleDraw = useMemo(
    () => (particles ? { draw: particleDrawOf(scalars), program: particles } : undefined),
    [particles, scalars]
  );
  const draws = useMemo(
    () => ({
      pointDraw,
      linePlacement: primitive === 'lines' ? placement : undefined,
      particles: particleDraw,
    }),
    [pointDraw, primitive, placement, particleDraw]
  );
  const undrawnOn = drawnOn === 'mesh' ? null : drawnOn;
  useEffect(() => {
    if (shader && undrawnOn) warnUndrawnShader(shader, undrawnOn);
  }, [shader, undrawnOn]);
  const drawsShader = shaded !== null && !undrawnOn;
  const placeholderAt = (mount: string | MaterialAttach | undefined) =>
    materialBagElement(drawnBag(MISSING_TEXTURE_MATERIAL, draws), mount, null);
  const placeholder = placeholderAt(attach);
  const standard = bags ? <StandardMaterialSlot bags={bags} attach={attach} draws={draws} /> : placeholder;
  // No bags while a map loads or once one never draws, so the placeholder stands before any shader.
  if (!drawsShader || !bags) return standard;
  return (
    <FadedMaterials attach={attach}>
      {(pass, mount) => (
        <SpatialShaderSlot
          source={shaded}
          attach={attach}
          swap={typeof mount === 'function' ? mount : undefined}
          isFaded={pass === 'alphaPass'}
          multiMesh={multiMesh}
          skinned={skinned}
          fallback={materialBagElement(drawnBag(bags[pass], draws), mount, null)}
          placeholder={placeholderAt(mount)}
        />
      )}
    </FadedMaterials>
  );
}
