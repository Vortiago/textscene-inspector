import { useMemo } from 'react';
import * as THREE from 'three';
import { importMaterialPath } from '../../../resources/formats/glb/glbProcessing';
import { importedProperties, importedTextures } from '../../../resources/formats/glb/importedMaterials';
import type { MeshSurface } from '../../../resources/formats/glb/meshInstances';
import type { SurfacePrimitive } from '../../../resources/meshes/godotSurface';
import type { ScopedReference } from '../../../resources/reading';
import type { BaseMaterialProperties } from '../../../resources/materials/material/types';
import { ALBEDO_TEXTURE_SIZE_PARAMETER } from '../../../godot/scene/baseMaterial3D';
import { textureParameterOf } from '../../../shaders/material/materialParameters';
import type { ParameterValue } from '../../../shaders/uniforms/transpiledUniform';
import { variant } from '../../../godot/variant/value/variant';
import { FadedMaterials } from '../../materials/FadedMaterials';
import { InstancePasses } from '../../materials/InstancePasses';
import { fileMaterial } from '../../materials/materialReference';
import { SpatialShaderSlot } from '../../spatialShader/SpatialShaderSlot';

interface GlbSurfaceProps {
  surface: MeshSurface;
  /** The surface's index in its mesh, which `surface_material_override/N` names. */
  index: number;
  /** The node's `surface_material_override/N` for this surface, if any. */
  override: ScopedReference | undefined;
}

export function GlbSurface({ surface, index, override }: GlbSurfaceProps) {
  const meshRef = useMemo(() => ({ current: surface }), [surface]);
  // Read before the first draw mounts: the surface holds the import's own material until then.
  const imported = useMemo(() => ownMaterialOf(surface), [surface]);
  const remap = importMaterialPath(imported);
  const source = override ?? (remap === undefined ? undefined : fileMaterial(remap));
  const skeleton = surface instanceof THREE.SkinnedMesh ? surface.skeleton : null;
  return (
    <InstancePasses
      meshRef={meshRef}
      primitive={primitiveOf(surface)}
      skeleton={skeleton}
      sources={source ? [source] : undefined}
      surfaceIndices={[index]}
      ownMaterial={<ImportedMaterial material={imported} isSkinned={skeleton !== null} />}
    />
  );
}

function ownMaterialOf(surface: MeshSurface): THREE.Material {
  const { material } = surface;
  if (Array.isArray(material))
    throw new Error(`expected one material on glTF surface ${surface.name}, got ${material.length}`);
  return material;
}

function primitiveOf(surface: THREE.Object3D): SurfacePrimitive {
  if (surface instanceof THREE.Points) return 'points';
  if (surface instanceof THREE.Line) return 'lines';
  return 'triangles';
}

/** The StandardMaterial3D Godot imports a glTF material as, with the textures GLTFLoader decoded. */
function ImportedMaterial({ material, isSkinned }: { material: THREE.Material; isSkinned: boolean }) {
  const source = useMemo(() => ({ baseMaterial: importedMaterialOf(material) }), [material]);
  const values = useMemo(() => importedTextureValues(material), [material]);
  return (
    <FadedMaterials>
      {(pass, mount) => (
        <SpatialShaderSlot
          source={source}
          swap={typeof mount === 'function' ? mount : undefined}
          isFaded={pass === 'alphaPass'}
          skinned={isSkinned}
          fallback={null}
          values={values}
        />
      )}
    </FadedMaterials>
  );
}

function importedMaterialOf(material: THREE.Material): BaseMaterialProperties {
  const properties = importedProperties(material);
  if (!properties) throw new Error(`expected a glTF import on material ${material.name}, got none`);
  return { materialClass: 'StandardMaterial3D', address: null, properties, resources: {} };
}

function importedTextureValues(material: THREE.Material): Record<string, ParameterValue> {
  const values: Record<string, ParameterValue> = {};
  for (const [property, texture] of importedTextures(material)) {
    values[textureParameterOf(property)!] = texture;
    if (property !== 'albedo_texture') continue;
    const { width, height } = texture.image as { width: number; height: number };
    values[ALBEDO_TEXTURE_SIZE_PARAMETER] = variant('VECTOR2I', { x: width, y: height });
  }
  return values;
}
