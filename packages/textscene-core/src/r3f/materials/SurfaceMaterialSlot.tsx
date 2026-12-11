import { useContext, useMemo } from 'react';
import { materialDrawOrder } from './materialDrawOrder';
import { cpuSkinnedTrailSource, CpuSkinnedTrailsContext } from './cpuSkinnedTrails';
import type { ScopedReference } from '../../resources/reading';
import { useSurfaceShader } from './useSurfaceShader';
import { HiddenSurface, SpatialShaderSlot } from '../spatialShader/SpatialShaderSlot';
import { FadedMaterials } from './FadedMaterials';
import type { MultiMeshFormat } from '../../godot/scene/multiMesh.js';

interface SurfaceMaterialSlotProps {
  /** The material this surface renders with; undefined = the renderer's default. */
  source: ScopedReference | undefined;
  /** R3F attach key: `material` for a single surface, `material-N` for many (`surfaceAttach`). */
  attach?: string;
  /** The rows of the MultiMesh the surface draws the instances of, none for a plain instance. */
  multiMesh?: MultiMeshFormat;
  /** The surface is a `THREE.SkinnedMesh`'s, whose skeleton moves its vertices. */
  skinned?: boolean;
  /** The surface holds blend shapes, which its draw's weights mix in. */
  blendShapes?: boolean;
}

/** One surface's material, drawn through its shader: Godot's default for no usable material. */
export function SurfaceMaterialSlot({
  source,
  attach,
  multiMesh,
  skinned,
  blendShapes,
}: SurfaceMaterialSlotProps) {
  const own = useSurfaceShader(source);
  const isCpuSkinnedTrail = useContext(CpuSkinnedTrailsContext);
  const drawOrder = useMemo(() => own && materialDrawOrder(source, own), [source, own]);
  if (!own) return <HiddenSurface attach={attach} />;
  const shaded = isCpuSkinnedTrail ? cpuSkinnedTrailSource(own) : own;
  return (
    <FadedMaterials attach={attach}>
      {(pass, mount) => (
        <SpatialShaderSlot
          source={shaded}
          drawOrder={drawOrder ?? undefined}
          attach={attach}
          swap={typeof mount === 'function' ? mount : undefined}
          isFaded={pass === 'alphaPass'}
          multiMesh={multiMesh}
          skinned={skinned}
          blendShapes={blendShapes}
        />
      )}
    </FadedMaterials>
  );
}
