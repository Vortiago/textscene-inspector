import { useMemo } from 'react';
import * as THREE from 'three';
import { importMaterialPath } from '../../../resources/formats/glb/glbProcessing';
import {
  importTemplateOf,
  importedProperties,
  importedTextures,
} from '../../../resources/formats/glb/importedMaterials';
import type { MeshSurface } from '../../../resources/formats/glb/meshInstances';
import { geometryPrimitive } from '../../../resources/meshes/godotSurface';
import type { ScopedReference } from '../../../resources/reading';
import type { BaseMaterialProperties } from '../../../resources/materials/material/types';
import { textureParameterOf } from '../../../shaders/material/materialParameters';
import type { ParameterValue } from '../../../shaders/uniforms/transpiledUniform';
import { perObject } from '@textscene/utils/perObject';
import { albedoValues } from '../../materials/albedoValues';
import { InstancePasses } from '../../materials/InstancePasses';
import { fileMaterial } from '../../materials/materialReference';
import { BaseMaterialSlot } from '../../materials/BaseMaterialSlot';

interface GlbSurfaceProps {
  surface: MeshSurface;
  /** The surface's index in its mesh, which `surface_material_override/N` names. */
  index: number;
  /** The node's `surface_material_override/N` for this surface, if any. */
  override: ScopedReference | undefined;
}

export function GlbSurface({ surface, index, override }: GlbSurfaceProps) {
  const meshRef = useMemo(() => ({ current: surface }), [surface]);
  const surfaceIndices = useMemo(() => [index], [index]);
  // Read before the first draw mounts: the surface holds the import's own material until then.
  const imported = useMemo(() => ownMaterialOf(surface), [surface]);
  const remap = importMaterialPath(imported);
  const source = override ?? (remap === undefined ? undefined : fileMaterial(remap));
  const skeleton = surface instanceof THREE.SkinnedMesh ? surface.skeleton : null;
  const blendShapes = (surface as Partial<THREE.Mesh>).morphTargetInfluences !== undefined;
  return (
    <InstancePasses
      meshRef={meshRef}
      primitive={geometryPrimitive(surface.geometry)}
      skeleton={skeleton}
      blendShapes={blendShapes}
      sources={source ? [source] : undefined}
      surfaceIndices={surfaceIndices}
      ownMaterial={
        <ImportedMaterial material={imported} isSkinned={skeleton !== null} blendShapes={blendShapes} />
      }
    />
  );
}

function ownMaterialOf(surface: MeshSurface): THREE.Material {
  const { material } = surface;
  if (Array.isArray(material))
    throw new Error(`expected one material on glTF surface ${surface.name}, got ${material.length}`);
  return material;
}

/** The StandardMaterial3D Godot imports a glTF material as, with the textures GLTFLoader decoded. */
function ImportedMaterial({
  material,
  isSkinned,
  blendShapes,
}: {
  material: THREE.Material;
  isSkinned: boolean;
  blendShapes: boolean;
}) {
  const template = importTemplateOf(material);
  return (
    <BaseMaterialSlot
      material={importedMaterialOf(template)}
      materialValues={importedTextureValuesOf(template)}
      skinned={isSkinned}
      blendShapes={blendShapes}
    />
  );
}

/** One import for each glTF material, so the surfaces of every instance that share it share its build. */
const importedMaterialOf = perObject((material: THREE.Material): BaseMaterialProperties => {
  const properties = importedProperties(material);
  if (!properties) throw new Error(`expected a glTF import on material ${material.name}, got none`);
  return { materialClass: 'StandardMaterial3D', address: null, properties, resources: {} };
});

/** One set of texture values for each glTF material, so its surfaces share a build. None untextured. */
const importedTextureValuesOf = perObject(
  (material: THREE.Material): Record<string, ParameterValue> | undefined => {
    const textures = importedTextures(material);
    if (textures.size === 0) return undefined;
    const values: Record<string, ParameterValue> = {};
    for (const [property, texture] of textures) {
      if (property === 'albedo_texture') Object.assign(values, albedoValues(texture));
      else values[textureParameterOf(property)!] = texture;
    }
    return values;
  }
);
