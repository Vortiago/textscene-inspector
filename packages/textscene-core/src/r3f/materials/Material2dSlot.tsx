import { useMemo, type ReactNode } from 'react';
import type { BaseMaterialProperties } from '../../resources/materials/material/types';
import { SpatialShaderSlot } from '../spatialShader/SpatialShaderSlot';
import { FadedMaterials } from './FadedMaterials';
import type { FadePass } from './fadeVariants';
import type { MaterialAttach } from './swappedMaterials';

interface Material2dSlotProps {
  /** The StandardMaterial3D of `get_material_for_2d` with the parameters the node sets on it. */
  material: BaseMaterialProperties;
  /** What a pass draws while the translator loads, and for a shader it refuses. */
  fallback: (pass: FadePass, attach: string | MaterialAttach | undefined) => ReactNode;
}

/** The material a Sprite3D or Label3D sets on its own mesh, drawn through Godot's generated shader. */
export function Material2dSlot({ material, fallback }: Material2dSlotProps) {
  const source = useMemo(() => ({ baseMaterial: material }), [material]);
  return (
    <FadedMaterials>
      {(pass, mount) => (
        <SpatialShaderSlot
          source={source}
          swap={typeof mount === 'function' ? mount : undefined}
          isFaded={pass === 'alphaPass'}
          fallback={fallback(pass, mount)}
        />
      )}
    </FadedMaterials>
  );
}
