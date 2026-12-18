import type * as THREE from 'three';
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import {
  gltfDefaultMaterial,
  gltfImportedMaterial,
  withRoughMetalImage,
  type GltfImportedMaterial,
  type GltfMaterialJson,
} from '../../../godot/import/gltfMaterials';
import { forEachSurfaceMaterial } from './surfaceMaterials';

const IMPORTED_KEY = 'textsceneImportedMaterial';

/** Written only by `cloneImportedMaterial`. An entry goes with its clone. */
// eslint-disable-next-line no-restricted-syntax -- the clone sets its entry: no build reads it from the key
const templates = new WeakMap<THREE.Material, THREE.Material>();

/** The GLTFLoader map each StandardMaterial3D texture property reads. */
const LOADER_MAPS = {
  albedo_texture: 'map',
  metallic_texture: 'metalnessMap',
  roughness_texture: 'roughnessMap',
  normal_texture: 'normalMap',
  ao_texture: 'aoMap',
  emission_texture: 'emissiveMap',
} as const;

type TextureProperty = keyof typeof LOADER_MAPS;

interface StoredImport {
  readonly properties: Readonly<Record<string, string>>;
  readonly textured: readonly string[];
}

/** Tags each surface material under `root` with the StandardMaterial3D Godot imports it as. */
export function importGltfMaterials(root: THREE.Object3D, parser: GLTFParser): void {
  const materials = (parser.json as { materials?: readonly GltfMaterialJson[] }).materials ?? [];
  forEachSurfaceMaterial(root, (material) => {
    const index = parser.associations.get(material)?.materials;
    // GLTFLoader gives a primitive with a COLOR_0 attribute its own copy with `vertexColors`.
    const hasVertexColor = material.vertexColors;
    const imported =
      index === undefined
        ? gltfDefaultMaterial(hasVertexColor)
        : withConvertedImages(
            gltfImportedMaterial(materials[index]!, parser.json, hasVertexColor),
            materials[index]!,
            material
          );
    tagImportedMaterial(material, imported);
  });
}

/** The rough-metal image the loader converted from a specular-glossiness pair, in the slots it set. */
function withConvertedImages(
  imported: GltfImportedMaterial,
  json: GltfMaterialJson,
  material: THREE.Material
): GltfImportedMaterial {
  const specular = json.extensions?.KHR_materials_pbrSpecularGlossiness?.specularGlossinessTexture?.index;
  if (specular === undefined) return imported;
  const { roughnessMap, metalnessMap } = material as Partial<THREE.MeshStandardMaterial>;
  return withRoughMetalImage(imported, specular, { roughness: !!roughnessMap, metallic: !!metalnessMap });
}

/** Keeps `imported` on `material`, which every clone copies. */
export function tagImportedMaterial(
  material: THREE.Material,
  { properties, textures }: GltfImportedMaterial
): void {
  const stored: StoredImport = { properties, textured: Object.keys(textures) };
  material.userData[IMPORTED_KEY] = stored;
}

/** A copy of `material` for one instance, which keeps the glTF's material as its template. */
export function cloneImportedMaterial(material: THREE.Material): THREE.Material {
  const clone = material.clone();
  templates.set(clone, importTemplateOf(material));
  return clone;
}

/** The glTF material `material` was cloned from, which every instance shares (`packed_scene.cpp:703`). */
export function importTemplateOf(material: THREE.Material): THREE.Material {
  return templates.get(material) ?? material;
}

/** The properties of the StandardMaterial3D `material` imports as, or undefined for one no glTF built. */
export function importedProperties(material: THREE.Material): Readonly<Record<string, string>> | undefined {
  return storedImport(material)?.properties;
}

/** Each texture property of `material`'s import with the texture GLTFLoader decoded for it. */
export function importedTextures(material: THREE.Material): Map<string, THREE.Texture> {
  const textures = new Map<string, THREE.Texture>();
  for (const property of storedImport(material)?.textured ?? []) {
    const map = (material as unknown as Record<string, THREE.Texture | null | undefined>)[
      LOADER_MAPS[property as TextureProperty]
    ];
    if (map) textures.set(property, map);
  }
  return textures;
}

function storedImport(material: THREE.Material): StoredImport | undefined {
  return material.userData[IMPORTED_KEY] as StoredImport | undefined;
}
