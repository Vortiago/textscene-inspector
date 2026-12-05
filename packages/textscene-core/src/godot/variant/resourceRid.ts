import { descendsFromClass, findInClassChain } from '../classdb/classBaseTypes.js';
import { shaderHasRid } from '../rendering/shaderLanguage.js';
import { dpiSvgHeader, dpiTextureInput } from '../rendering/dpiTexture.js';
import { stringify } from './variantStringify.js';
import { VARIANT_TYPE as T } from './variantType.js';
import type { ResourceReference, VariantValue } from './variantValue.js';

type FileObject = Extract<VariantValue, { type: typeof T.OBJECT }>;
export type RidSource = FileObject | 'self' | null;
export type RidSourceReading = (value: ResourceReference | FileObject) => RidSource | undefined;

// variant.cpp:2008-2027 calls get_rid() for the server handle, defaulting to RID() in resource.cpp:609.
const OWNERS = new Set([
  'ArrayMesh',
  'ImmediateMesh',
  'PlaceholderMesh',
  'PrimitiveMesh',
  'MultiMesh',
  'VisualShader',
  'ShaderMaterial',
  'BaseMaterial3D',
  'ParticleProcessMaterial',
  'CanvasItemMaterial',
  'ProceduralSkyMaterial',
  'PhysicalSkyMaterial',
  'PanoramaSkyMaterial',
  'FogMaterial',
  'Sky',
  'Environment',
  'CameraAttributes',
  'Shape2D',
  'Shape3D',
  'Compositor',
  'CompositorEffect',
  'VoxelGIData',
  'LightmapGIData',
  'Occluder3D',
  'OccluderPolygon2D',
  'TextLine',
  'TextParagraph',
  'AnimatedTexture',
  'CameraTexture',
  'CanvasTexture',
  'ExternalTexture',
  'ViewportTexture',
  'ImageTexture',
  'ImageTexture3D',
  'ImageTextureLayered',
  'PlaceholderTexture2D',
  'PlaceholderTexture3D',
  'PlaceholderTextureLayered',
  'CurveTexture',
  'CurveXYZTexture',
  'GradientTexture1D',
  'GradientTexture2D',
  'NoiseTexture2D',
  'NoiseTexture3D',
  'Texture2DRD',
  'Texture3DRD',
  'TextureLayeredRD',
  'CompressedTexture2D',
  'CompressedTexture3D',
  'CompressedTextureLayered',
  'PortableCompressedTexture2D',
]);

export function ridProperty(type: string): string | undefined {
  switch (type) {
    case 'AtlasTexture':
      return 'atlas';
    case 'Shader':
      return 'code';
    case 'DPITexture':
      return '_source';
    default:
      return undefined;
  }
}

// atlas_texture.cpp:55-61 forwards the sheet's RID. shader.cpp:54 and dpi_texture.cpp:189 need source text.
export function ridFromProperty(
  type: string,
  value: VariantValue | undefined,
  reading?: RidSourceReading
): RidSource {
  if (type === 'AtlasTexture') {
    if (value?.type !== T.OBJECT) return null;
    const name = value.className ?? value.resource?.className;
    return name && !descendsFromClass(name, 'Texture2D') ? null : ridOwner(value, reading);
  }
  return value && shaderHasRid(stringify(value)) ? 'self' : null;
}

export function ridOwner(value: FileObject, reading?: RidSourceReading): FileObject | null {
  const name = value.className ?? value.resource?.className;
  if (!name) return value;
  const property = ridProperty(name);
  if (property) {
    if (name === 'DPITexture' && !value.resource) {
      if (reading) return reading(value) === null ? null : value;
      const input = dpiTextureInput(value.properties ?? []);
      return input && dpiSvgHeader(input) ? value : null;
    }
    const source = value.resource
      ? reading?.(value.resource)
      : ridFromProperty(name, new Map(value.properties).get(property), reading);
    // An unresolved runtime handle can still be identified on repeated uses of the same object.
    return source === 'self' || source === undefined ? value : source;
  }
  return findInClassChain(name, (type) => OWNERS.has(type) || undefined) ? value : null;
}
