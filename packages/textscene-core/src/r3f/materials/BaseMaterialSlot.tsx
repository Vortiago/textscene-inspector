import { useMemo } from 'react';
import type { BaseMaterialProperties } from '../../resources/materials/material/types';
import { SpatialShaderSlot } from '../spatialShader/SpatialShaderSlot';
import { FadedMaterials } from './FadedMaterials';
import type { ParameterValue } from '../../shaders/uniforms/transpiledUniform';

interface BaseMaterialSlotProps {
  /** The StandardMaterial3D a node or an import builds itself, such as `get_material_for_2d`'s. */
  material: BaseMaterialProperties;
  /** The parameters the material holds beside its properties, such as an imported glTF's textures. */
  materialValues?: Readonly<Record<string, ParameterValue>>;
  /** The parameters the node sets on the material's shader itself, such as Label3D's font texture. */
  values?: Readonly<Record<string, ParameterValue>>;
  /** The surface is a `THREE.SkinnedMesh`'s, whose skeleton moves its vertices. */
  skinned?: boolean;
  /** The surface holds blend shapes, which its draw's weights mix in. */
  blendShapes?: boolean;
}

/** A material a leaf builds itself, drawn through the shader Godot generates for it. */
export function BaseMaterialSlot({
  material,
  materialValues,
  values,
  skinned,
  blendShapes,
}: BaseMaterialSlotProps) {
  const source = useMemo(() => ({ baseMaterial: material }), [material]);
  return (
    <FadedMaterials>
      {(pass, mount) => (
        <SpatialShaderSlot
          source={source}
          swap={typeof mount === 'function' ? mount : undefined}
          isFaded={pass === 'alphaPass'}
          skinned={skinned}
          blendShapes={blendShapes}
          materialValues={materialValues}
          values={values}
        />
      )}
    </FadedMaterials>
  );
}
