import { rstrip } from '../string/rstrip.js';

interface GltfTextureInfoJson {
  readonly index?: number;
  readonly scale?: number;
  readonly extensions?: {
    readonly KHR_texture_transform?: {
      readonly offset?: readonly number[];
      readonly scale?: readonly number[];
    };
  };
}

/** The `materials[i]` members the importer reads. */
export interface GltfMaterialJson {
  readonly pbrMetallicRoughness?: {
    readonly baseColorFactor?: readonly number[];
    readonly baseColorTexture?: GltfTextureInfoJson;
    readonly metallicFactor?: number;
    readonly roughnessFactor?: number;
    readonly metallicRoughnessTexture?: GltfTextureInfoJson;
  };
  readonly normalTexture?: GltfTextureInfoJson;
  readonly occlusionTexture?: GltfTextureInfoJson;
  readonly emissiveTexture?: GltfTextureInfoJson;
  readonly emissiveFactor?: readonly number[];
  readonly alphaMode?: string;
  readonly alphaCutoff?: number;
  readonly doubleSided?: boolean;
  readonly extensions?: {
    readonly KHR_materials_unlit?: object;
    readonly KHR_materials_emissive_strength?: { readonly emissiveStrength?: number };
    readonly KHR_materials_pbrSpecularGlossiness?: {
      readonly diffuseFactor?: readonly number[];
      readonly diffuseTexture?: GltfTextureInfoJson;
      readonly glossinessFactor?: number;
      readonly specularGlossinessTexture?: GltfTextureInfoJson;
    };
  };
}

/** The glTF `textures` and `samplers` arrays a material's texture slots resolve through. */
interface GltfMaterialDocument {
  readonly textures?: readonly { readonly sampler?: number }[];
  readonly samplers?: readonly {
    readonly minFilter?: number;
    readonly wrapS?: number;
    readonly wrapT?: number;
  }[];
}

/** A StandardMaterial3D as Godot's importer builds it. */
export interface GltfImportedMaterial {
  /** StandardMaterial3D properties as a `.tres` writes them, by property name. */
  readonly properties: Readonly<Record<string, string>>;
  /** The glTF texture index each texture property reads, as `albedo_texture`. */
  readonly textures: Readonly<Record<string, number>>;
}

const TEXTURE_FILTER_NEAREST = 0;
const TEXTURE_FILTER_LINEAR = 1;
const TEXTURE_FILTER_NEAREST_WITH_MIPMAPS = 2;
const TEXTURE_FILTER_LINEAR_WITH_MIPMAPS = 3;
const TRANSPARENCY_ALPHA_SCISSOR = 2;
const TRANSPARENCY_ALPHA_DEPTH_PRE_PASS = 4;
const CULL_DISABLED = 2;
const EMISSION_OP_MULTIPLY = 1;
const CHANNEL_RED = 0;
const CHANNEL_GREEN = 1;
const CHANNEL_BLUE = 2;

const GLTF_NEAREST = 9728;
const GLTF_LINEAR = 9729;
const GLTF_NEAREST_MIPMAP_NEAREST = 9984;
const GLTF_NEAREST_MIPMAP_LINEAR = 9986;
const GLTF_REPEAT = 10497;

/** The shortest digits that read back as the same 32-bit float, as Godot writes it. */
function floatText(value: number): string {
  const single = Math.fround(value);
  for (let digits = 1; digits <= 9; digits++) {
    const text = single.toPrecision(digits);
    if (Math.fround(Number(text)) === single) return withoutTrailingZeros(text);
  }
  return String(single);
}

function withoutTrailingZeros(text: string): string {
  const [mantissa = '', exponent] = text.split('e');
  const trimmed = mantissa.includes('.') ? rstrip(rstrip(mantissa, '0'), '.') : mantissa;
  if (exponent === undefined) return trimmed;
  const sign = exponent.startsWith('-') ? '-' : '+';
  return `${trimmed}e${sign}${exponent.replace(/^[+-]/, '').padStart(2, '0')}`;
}

/** A `float` property: whole numbers keep a `.0`. */
function floatProperty(value: number): string {
  const text = floatText(value);
  return /^-?\d+$/.test(text) ? `${text}.0` : text;
}

function vector3(x: number, y: number, z: number): string {
  return `Vector3(${floatText(x)}, ${floatText(y)}, ${floatText(z)})`;
}

function color(r: number, g: number, b: number, a: number): string {
  return `Color(${floatText(r)}, ${floatText(g)}, ${floatText(b)}, ${floatText(a)})`;
}

/** One channel of `Color::linear_to_srgb` in 32-bit floats (color.h:199). */
function linearToSrgb(channel: number): number {
  const linear = Math.fround(channel);
  if (linear < Math.fround(0.0031308)) return Math.fround(Math.fround(12.92) * linear);
  return Math.fround(1.055 * Math.fround(Math.pow(linear, Math.fround(1 / 2.4))) - 0.055);
}

function srgbColor(factor: readonly number[], length: 3 | 4, name: string): string {
  if (factor.length !== length)
    throw new Error(`expected ${length} numbers in ${name}, got ${factor.length}`);
  const [r, g, b] = factor.map(linearToSrgb) as [number, number, number];
  return color(r, g, b, factor[3] ?? 1);
}

/** The filter follows the minification filter (gltf_texture_sampler.h:99). */
function filterMode(minFilter: number): number {
  switch (minFilter) {
    case GLTF_NEAREST:
      return TEXTURE_FILTER_NEAREST;
    case GLTF_LINEAR:
      return TEXTURE_FILTER_LINEAR;
    case GLTF_NEAREST_MIPMAP_NEAREST:
    case GLTF_NEAREST_MIPMAP_LINEAR:
      return TEXTURE_FILTER_NEAREST_WITH_MIPMAPS;
    default:
      return TEXTURE_FILTER_LINEAR_WITH_MIPMAPS;
  }
}

/** Only `wrapT` counts, as `set_wrap_t` writes `wrap_s` (gltf_texture_sampler.h:84). */
function repeats(sampler: { readonly wrapT?: number }): boolean {
  return (sampler.wrapT ?? GLTF_REPEAT) === GLTF_REPEAT;
}

/** The sampler properties of a texture, none when the document lacks it (gltf_document.cpp:2549). */
function samplerProperties(document: GltfMaterialDocument, texture: number): Record<string, string> {
  const textureJson = document.textures?.[texture];
  if (!textureJson) return {};
  const sampler = textureJson.sampler === undefined ? {} : document.samplers?.[textureJson.sampler];
  if (!sampler) return {};
  return {
    texture_filter: String(filterMode(sampler.minFilter ?? 9987)),
    texture_repeat: String(repeats(sampler)),
  };
}

/** The uv1 offset and scale of KHR_texture_transform (gltf_document.cpp:3120). */
function textureTransformProperties(info: GltfTextureInfoJson): Record<string, string> {
  const transform = info.extensions?.KHR_texture_transform;
  const properties: Record<string, string> = {};
  if (transform?.offset?.length === 2)
    properties.uv1_offset = vector3(transform.offset[0]!, transform.offset[1]!, 0);
  if (transform?.scale?.length === 2)
    properties.uv1_scale = vector3(transform.scale[0]!, transform.scale[1]!, 1);
  return properties;
}

/** Collects the properties and texture slots one material sets, in Godot's order. */
class MaterialBuilder {
  readonly properties: Record<string, string> = {};
  readonly textures: Record<string, number> = {};

  constructor(readonly document: GltfMaterialDocument) {}

  set(properties: Record<string, string>): void {
    Object.assign(this.properties, properties);
  }

  /** A slot reads the texture only when the document holds it. */
  texture(slot: string, index: number): void {
    if (this.holds(index)) this.textures[slot] = index;
  }

  holds(...indices: number[]): boolean {
    return indices.every((index) => this.document.textures?.[index] !== undefined);
  }

  result(): GltfImportedMaterial {
    return { properties: this.properties, textures: this.textures };
  }
}

function addSpecularGlossiness(
  builder: MaterialBuilder,
  extension: NonNullable<NonNullable<GltfMaterialJson['extensions']>['KHR_materials_pbrSpecularGlossiness']>
): void {
  const diffuse = extension.diffuseTexture;
  if (diffuse?.index !== undefined) {
    builder.set(samplerProperties(builder.document, diffuse.index));
    builder.texture('albedo_texture', diffuse.index);
  }
  if (extension.diffuseFactor)
    builder.set({ albedo_color: srgbColor(extension.diffuseFactor, 4, 'diffuseFactor') });
  if (extension.glossinessFactor !== undefined) {
    const glossiness = Math.min(Math.max(extension.glossinessFactor, 0), 1);
    builder.set({ roughness: floatProperty(1 - glossiness) });
  }
  const specular = extension.specularGlossinessTexture?.index;
  if (diffuse?.index !== undefined && specular !== undefined && builder.holds(diffuse.index, specular))
    builder.set({ roughness: floatProperty(1), metallic: floatProperty(1) }); // gltf_document.cpp:3189-3190
}

function addMetallicRoughness(
  builder: MaterialBuilder,
  pbr: NonNullable<GltfMaterialJson['pbrMetallicRoughness']>
): void {
  if (pbr.baseColorFactor)
    builder.set({ albedo_color: srgbColor(pbr.baseColorFactor, 4, 'baseColorFactor') });
  const baseColor = pbr.baseColorTexture;
  if (baseColor) {
    if (baseColor.index !== undefined) {
      builder.texture('albedo_texture', baseColor.index);
      builder.set(samplerProperties(builder.document, baseColor.index));
    }
    if (!pbr.baseColorFactor) builder.set({ albedo_color: color(1, 1, 1, 1) });
    builder.set(textureTransformProperties(baseColor));
  }
  builder.set({
    metallic: floatProperty(pbr.metallicFactor ?? 1),
    roughness: floatProperty(pbr.roughnessFactor ?? 1),
  });
  if (pbr.metallicRoughnessTexture?.index !== undefined) {
    const { index } = pbr.metallicRoughnessTexture;
    builder.texture('metallic_texture', index);
    builder.texture('roughness_texture', index);
    builder.set({
      metallic_texture_channel: String(CHANNEL_BLUE),
      roughness_texture_channel: String(CHANNEL_GREEN),
    });
  }
}

function addNormalAndOcclusion(builder: MaterialBuilder, material: GltfMaterialJson): void {
  const normal = material.normalTexture;
  if (normal) {
    if (normal.index !== undefined) {
      builder.texture('normal_texture', normal.index);
      builder.set({ normal_enabled: 'true' });
    }
    if (normal.scale !== undefined) builder.set({ normal_scale: floatProperty(normal.scale) });
  }
  const occlusion = material.occlusionTexture;
  if (occlusion?.index !== undefined) {
    builder.texture('ao_texture', occlusion.index);
    builder.set({ ao_texture_channel: String(CHANNEL_RED), ao_enabled: 'true' });
  }
}

function addEmission(builder: MaterialBuilder, material: GltfMaterialJson): void {
  if (material.emissiveFactor) {
    builder.set({
      emission_enabled: 'true',
      emission: srgbColor(material.emissiveFactor, 3, 'emissiveFactor'),
    });
  }
  const emissive = material.emissiveTexture;
  if (emissive?.index === undefined) return;
  builder.texture('emission_texture', emissive.index);
  builder.set({ emission_enabled: 'true', emission_operator: String(EMISSION_OP_MULTIPLY) });
  if (!material.emissiveFactor) builder.set({ emission: color(1, 1, 1, 1) });
}

function addAlpha(builder: MaterialBuilder, material: GltfMaterialJson): void {
  if (material.doubleSided) builder.set({ cull_mode: String(CULL_DISABLED) });
  if (material.alphaMode === 'BLEND')
    builder.set({ transparency: String(TRANSPARENCY_ALPHA_DEPTH_PRE_PASS) });
  if (material.alphaMode === 'MASK') builder.set({ transparency: String(TRANSPARENCY_ALPHA_SCISSOR) });
  builder.set({ alpha_scissor_threshold: floatProperty(material.alphaCutoff ?? 0.5) });
}

/** The StandardMaterial3D Godot builds for one glTF material (gltf_document.cpp:2930). */
export function gltfImportedMaterial(
  material: GltfMaterialJson,
  document: GltfMaterialDocument,
  hasVertexColor: boolean
): GltfImportedMaterial {
  const builder = new MaterialBuilder(document);
  const extensions = material.extensions ?? {};
  if (extensions.KHR_materials_unlit) builder.set({ shading_mode: '0' });
  const strength = extensions.KHR_materials_emissive_strength?.emissiveStrength;
  if (strength !== undefined) builder.set({ emission_energy_multiplier: floatProperty(strength) });
  // spec_gloss_to_rough_metal's scalars port, not its image rewrite (gltf_document.cpp:3166).
  if (extensions.KHR_materials_pbrSpecularGlossiness) {
    addSpecularGlossiness(builder, extensions.KHR_materials_pbrSpecularGlossiness);
  } else if (material.pbrMetallicRoughness) {
    addMetallicRoughness(builder, material.pbrMetallicRoughness);
  }
  addNormalAndOcclusion(builder, material);
  addEmission(builder, material);
  addAlpha(builder, material);
  if (hasVertexColor) builder.set({ vertex_color_use_as_albedo: 'true' });
  return builder.result();
}

/** The texture slots the rough-metal image of a specular-glossiness import fills. */
export interface RoughMetalSlots {
  readonly roughness: boolean;
  readonly metallic: boolean;
}

/** `imported` with the rough-metal image bound where its texels fill a slot (gltf_document.cpp:3237-3246). */
export function withRoughMetalImage(
  imported: GltfImportedMaterial,
  specularTexture: number,
  slots: RoughMetalSlots
): GltfImportedMaterial {
  const properties = { ...imported.properties };
  const textures = { ...imported.textures };
  if (slots.roughness) {
    textures.roughness_texture = specularTexture;
    properties.roughness_texture_channel = String(CHANNEL_GREEN);
  }
  if (slots.metallic) {
    textures.metallic_texture = specularTexture;
    properties.metallic_texture_channel = String(CHANNEL_BLUE);
  }
  return { properties, textures };
}

/** The StandardMaterial3D for a primitive with no material (gltf_document.cpp:1929). */
export function gltfDefaultMaterial(hasVertexColor: boolean): GltfImportedMaterial {
  return { properties: hasVertexColor ? { vertex_color_use_as_albedo: 'true' } : {}, textures: {} };
}
