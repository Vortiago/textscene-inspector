import * as THREE from 'three';
import type { GLTFLoaderPlugin, GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { gltfObjects, isGltfJsonObject, type GltfJsonObject } from '../../../godot/import/gltf';
import { specGlossToRoughMetal } from '../../../godot/import/gltfSpecGloss';
import { clamp, type Rgba } from '../../../godot/math/math';
import { TextureFilter } from '../../../godot/rendering/materials/textureFilter';
import { readImagePixels } from '../image/imagePixels';
import { mipChain } from '../../processing/mipChain';
import { texelTexture } from '../../textures/texelTexture';
import { recordedGodotFormat, recordGodotFormat, sourceColorSpace } from '../../textures/sourceColorSpace';
import { forEachMaterialTexture } from './surfaceMaterials';
import { textureView } from '../../textures/textureView';
import { isGreyscaleSource } from '../../../godot/import/imageSourceFormat';
import { godotTextureFilterState, type TextureFilterState } from '../../textures/godotTextureFilter';

const extension = 'KHR_materials_pbrSpecularGlossiness';

function factor(def: GltfJsonObject, name: string, size: number): number[] | undefined {
  if (!(name in def)) return undefined;
  const value = def[name];
  if (!Array.isArray(value) || value.length !== size) throw new Error(`glTF: ${name} needs ${size} numbers.`);
  return value.map(Number);
}

function textureIndex(ref: unknown, textures: unknown): number | undefined {
  if (!isGltfJsonObject(ref) || typeof ref.index !== 'number' || !Array.isArray(textures)) return undefined;
  return textures[ref.index] === undefined ? undefined : ref.index;
}

interface SpecGlossImages {
  diffuse: number | undefined;
  specular: number | undefined;
  factor: Rgba;
  gloss: number;
}

function samplerFilter(texture: THREE.Texture | null): number {
  // gltf_texture_sampler.h:87-102
  switch (texture?.minFilter) {
    case THREE.NearestFilter:
      return TextureFilter.NEAREST;
    case THREE.LinearFilter:
      return TextureFilter.LINEAR;
    case THREE.NearestMipmapLinearFilter:
    case THREE.NearestMipmapNearestFilter:
      return TextureFilter.NEAREST_WITH_MIPMAPS;
    default:
      return TextureFilter.LINEAR_WITH_MIPMAPS;
  }
}

function sampleMaterial(
  material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial,
  source: THREE.Texture | null,
  filter: TextureFilterState
) {
  // gltf_texture_sampler.h:131-136
  const wrap =
    !source || (source.wrapS === THREE.RepeatWrapping && source.wrapT === THREE.RepeatWrapping)
      ? THREE.RepeatWrapping
      : THREE.ClampToEdgeWrapping;
  const sampled = new Map<THREE.Texture, THREE.Texture>();
  forEachMaterialTexture(material, (value, key) => {
    let texture = sampled.get(value);
    if (!texture) {
      texture = textureView(value, {
        colorSpace: value.colorSpace as THREE.ColorSpace,
        channel: value.channel,
        wrap,
        filter,
      });
      sampled.set(value, texture);
    }
    Object.assign(material, { [key]: texture });
  });
}

// gltf_document.cpp:3166-3229
async function materialWithImages(parser: GLTFParser, index: number, images: SpecGlossImages) {
  const loadTexture = (texture: number | undefined) =>
    texture === undefined
      ? null
      : (parser.getDependency('texture', texture) as Promise<THREE.Texture | null>);
  const [material, source, specular] = await Promise.all([
    parser.loadMaterial(index) as Promise<THREE.MeshStandardMaterial | THREE.MeshBasicMaterial>,
    loadTexture(images.diffuse),
    loadTexture(images.specular),
  ]);
  const filter = godotTextureFilterState(samplerFilter(source));
  const diffusePixels = specular && source && readImagePixels(source.image);
  const specularPixels = specular && readImagePixels(specular.image);
  if (source && diffusePixels && specularPixels) {
    const format = recordedGodotFormat(source);
    const grayscale = isGreyscaleSource(format);
    const { albedo, roughMetal, hasMetal, hasRoughness } = specGlossToRoughMetal(
      diffusePixels,
      specularPixels,
      images.factor,
      images.gloss,
      grayscale
    );
    const { width, height } = specularPixels;
    const convertedTexture = (data: Uint8Array, colorSpace: THREE.ColorSpace) => {
      const base = { data, width, height };
      const texture = texelTexture(source, filter.generateMipmaps ? mipChain(base, false) : [base]);
      texture.colorSpace = colorSpace;
      return texture;
    };
    material.map = recordGodotFormat(
      convertedTexture(albedo, THREE.SRGBColorSpace),
      grayscale ? format : 'RGBA8'
    );
    if (material instanceof THREE.MeshStandardMaterial) {
      material.roughness = material.metalness = 1;
      if (hasMetal || hasRoughness) {
        const rm = convertedTexture(roughMetal, THREE.NoColorSpace);
        if (hasMetal) material.metalnessMap = rm;
        if (hasRoughness) material.roughnessMap = rm;
      }
    }
  } else if (source) {
    // A normal or an occlusion map may sample the same source as raw bytes.
    material.map = textureView(source, { colorSpace: sourceColorSpace(source) });
  }
  sampleMaterial(material, source, filter);
  return material;
}

export function convertingSpecularGlossiness(parser: GLTFParser): GLTFLoaderPlugin {
  const images = new Map<number, SpecGlossImages>();
  return {
    name: extension,
    beforeRoot: async () => {
      for (const [index, material] of gltfObjects(parser.json.materials).entries()) {
        const extensions = material.extensions;
        if (!isGltfJsonObject(extensions) || !(extension in extensions)) continue;
        const spec = extensions[extension];
        const def = isGltfJsonObject(spec) ? spec : {};
        const diffuse = factor(def, 'diffuseFactor', 4);
        const [r = 1, g = 1, b = 1] = factor(def, 'specularFactor', 3) ?? [];
        const gloss = 'glossinessFactor' in def ? Math.fround(Number(def.glossinessFactor)) : undefined;
        const diffuseIndex = textureIndex(def.diffuseTexture, parser.json.textures);
        // Three queues texture reads before extendMaterialParams and skips that hook for unlit materials.
        material.pbrMetallicRoughness = {
          baseColorFactor: diffuse,
          metallicFactor: 0,
          roughnessFactor: gloss === undefined ? 1 : 1 - clamp(gloss, 0, 1),
        };
        images.set(index, {
          diffuse: diffuseIndex,
          specular:
            diffuseIndex === undefined
              ? undefined
              : textureIndex(def.specularGlossinessTexture, parser.json.textures),
          factor: { r: Math.fround(r), g: Math.fround(g), b: Math.fround(b), a: 1 },
          gloss: gloss ?? 1,
        });
      }
    },
    loadMaterial: (index) => {
      const pair = images.get(index);
      return pair ? materialWithImages(parser, index, pair) : null;
    },
  };
}
