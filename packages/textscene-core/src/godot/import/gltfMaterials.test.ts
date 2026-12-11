import { describe, expect, it } from 'vitest';
import { gltfDefaultMaterial, gltfImportedMaterial, withRoughMetalImage } from './gltfMaterials';

type GltfMaterialDocument = Parameters<typeof gltfImportedMaterial>[1];

const oneTexture: GltfMaterialDocument = { textures: [{}] };

describe('gltfImportedMaterial', () => {
  it('imports the metallic-roughness factors', () => {
    const { properties } = gltfImportedMaterial(
      {
        pbrMetallicRoughness: {
          baseColorFactor: [1, 0.5, 0.2, 1],
          metallicFactor: 0.25,
          roughnessFactor: 0.5,
        },
      },
      {},
      false
    );
    expect(properties.albedo_color).toBe('Color(1, 0.735357, 0.48452926, 1)');
    expect(properties.metallic).toBe('0.25');
    expect(properties.roughness).toBe('0.5');
  });

  it('sets metallic and roughness to 1.0 when the factors are absent', () => {
    const { properties } = gltfImportedMaterial({ pbrMetallicRoughness: {} }, {}, false);
    expect(properties).toMatchObject({ metallic: '1.0', roughness: '1.0' });
  });

  it('sets nothing for a material without pbrMetallicRoughness', () => {
    expect(gltfImportedMaterial({}, {}, false).properties).toEqual({ alpha_scissor_threshold: '0.5' });
  });

  it('converts the red channel with the power segment', () => {
    const { properties } = gltfImportedMaterial(
      { pbrMetallicRoughness: { baseColorFactor: [0.5, 0, 0, 0.5] } },
      {},
      false
    );
    expect(properties.albedo_color).toBe('Color(0.735357, 0, 0, 0.5)');
  });

  it('keeps a channel below the sRGB knee on the linear segment', () => {
    const { properties } = gltfImportedMaterial(
      { pbrMetallicRoughness: { baseColorFactor: [0.002, 0, 0, 0.5] } },
      {},
      false
    );
    expect(properties.albedo_color).toBe('Color(0.025840001, 0, 0, 0.5)');
  });

  it('throws when baseColorFactor does not hold four numbers', () => {
    expect(() =>
      gltfImportedMaterial({ pbrMetallicRoughness: { baseColorFactor: [1, 1, 1] } }, {}, false)
    ).toThrow('expected 4 numbers in baseColorFactor, got 3');
  });

  it('throws when emissiveFactor does not hold three numbers', () => {
    expect(() => gltfImportedMaterial({ emissiveFactor: [1, 1, 1, 1] }, {}, false)).toThrow(
      'expected 3 numbers in emissiveFactor, got 4'
    );
  });

  it('reads the base colour texture and turns the albedo white without a factor', () => {
    const result = gltfImportedMaterial(
      { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
      oneTexture,
      false
    );
    expect(result.textures).toEqual({ albedo_texture: 0 });
    expect(result.properties.albedo_color).toBe('Color(1, 1, 1, 1)');
  });

  it('leaves a texture the document lacks unread', () => {
    const result = gltfImportedMaterial(
      { pbrMetallicRoughness: { baseColorTexture: { index: 3 } } },
      oneTexture,
      false
    );
    expect(result.textures).toEqual({});
  });

  it('maps the default sampler to linear filtering with mipmaps and repeat', () => {
    const { properties } = gltfImportedMaterial(
      { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
      oneTexture,
      false
    );
    expect(properties).toMatchObject({ texture_filter: '3', texture_repeat: 'true' });
  });

  it('maps a nearest, clamped sampler to texture_filter 0 and texture_repeat false', () => {
    const document: GltfMaterialDocument = {
      textures: [{ sampler: 0 }],
      samplers: [{ minFilter: 9728, wrapS: 33071, wrapT: 33071 }],
    };
    const { properties } = gltfImportedMaterial(
      { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
      document,
      false
    );
    expect(properties).toMatchObject({ texture_filter: '0', texture_repeat: 'false' });
  });

  it('ignores wrapS, as Godot writes wrapT over it', () => {
    const document: GltfMaterialDocument = { textures: [{ sampler: 0 }], samplers: [{ wrapS: 33071 }] };
    const { properties } = gltfImportedMaterial(
      { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
      document,
      false
    );
    expect(properties.texture_repeat).toBe('true');
  });

  it('writes the KHR_texture_transform offset and scale', () => {
    const baseColorTexture = {
      index: 0,
      extensions: { KHR_texture_transform: { offset: [0.5, 0.25], scale: [2, 3] } },
    };
    const { properties } = gltfImportedMaterial(
      { pbrMetallicRoughness: { baseColorTexture } },
      oneTexture,
      false
    );
    expect(properties).toMatchObject({ uv1_offset: 'Vector3(0.5, 0.25, 0)', uv1_scale: 'Vector3(2, 3, 1)' });
  });

  it('reads one metallic-roughness texture into both slots with blue and green channels', () => {
    const result = gltfImportedMaterial(
      { pbrMetallicRoughness: { metallicRoughnessTexture: { index: 0 } } },
      oneTexture,
      false
    );
    expect(result.textures).toEqual({ metallic_texture: 0, roughness_texture: 0 });
    expect(result.properties).toMatchObject({
      metallic_texture_channel: '2',
      roughness_texture_channel: '1',
    });
  });

  it('enables normal mapping with the texture and scale', () => {
    const result = gltfImportedMaterial({ normalTexture: { index: 0, scale: 2 } }, oneTexture, false);
    expect(result.textures).toEqual({ normal_texture: 0 });
    expect(result.properties).toMatchObject({ normal_enabled: 'true', normal_scale: '2.0' });
  });

  it('enables ambient occlusion on the red channel', () => {
    const result = gltfImportedMaterial({ occlusionTexture: { index: 0 } }, oneTexture, false);
    expect(result.textures).toEqual({ ao_texture: 0 });
    expect(result.properties).toMatchObject({ ao_enabled: 'true', ao_texture_channel: '0' });
  });

  it('converts emissiveFactor to sRGB and enables emission', () => {
    const { properties } = gltfImportedMaterial({ emissiveFactor: [1, 0, 0] }, {}, false);
    expect(properties).toMatchObject({ emission_enabled: 'true', emission: 'Color(1, 0, 0, 1)' });
  });

  it('multiplies an emissive texture with white when emissiveFactor is absent', () => {
    const result = gltfImportedMaterial({ emissiveTexture: { index: 0 } }, oneTexture, false);
    expect(result.textures).toEqual({ emission_texture: 0 });
    expect(result.properties).toMatchObject({ emission_operator: '1', emission: 'Color(1, 1, 1, 1)' });
  });

  it('sets the emission energy multiplier from KHR_materials_emissive_strength', () => {
    const extensions = { KHR_materials_emissive_strength: { emissiveStrength: 5 } };
    expect(gltfImportedMaterial({ extensions }, {}, false).properties.emission_energy_multiplier).toBe('5.0');
  });

  it('makes KHR_materials_unlit unshaded', () => {
    expect(
      gltfImportedMaterial({ extensions: { KHR_materials_unlit: {} } }, {}, false).properties.shading_mode
    ).toBe('0');
  });

  it('disables culling for a double-sided material', () => {
    expect(gltfImportedMaterial({ doubleSided: true }, {}, false).properties.cull_mode).toBe('2');
  });

  it('keeps back-face culling when doubleSided is false', () => {
    expect(gltfImportedMaterial({ doubleSided: false }, {}, false).properties).not.toHaveProperty(
      'cull_mode'
    );
  });

  it('maps alphaMode BLEND to depth pre-pass and MASK to scissor with the cutoff', () => {
    expect(gltfImportedMaterial({ alphaMode: 'BLEND' }, {}, false).properties.transparency).toBe('4');
    const mask = gltfImportedMaterial({ alphaMode: 'MASK', alphaCutoff: 0.25 }, {}, false).properties;
    expect(mask).toMatchObject({ transparency: '2', alpha_scissor_threshold: '0.25' });
  });

  it('ignores an unknown alphaMode', () => {
    expect(gltfImportedMaterial({ alphaMode: 'OPAQUE' }, {}, false).properties).not.toHaveProperty(
      'transparency'
    );
  });

  it('sets vertex_color_use_as_albedo when the primitive has COLOR_0', () => {
    expect(gltfImportedMaterial({}, {}, true).properties.vertex_color_use_as_albedo).toBe('true');
  });

  it('takes roughness from glossiness, clamped, in the specular-glossiness workflow', () => {
    const extensions = {
      KHR_materials_pbrSpecularGlossiness: { glossinessFactor: 1.5, diffuseFactor: [1, 1, 1, 1] },
    };
    const { properties } = gltfImportedMaterial({ extensions }, {}, false);
    expect(properties).toMatchObject({ roughness: '0.0', albedo_color: 'Color(1, 1, 1, 1)' });
    expect(properties).not.toHaveProperty('metallic');
  });

  it('reads the diffuse texture and its sampler in the specular-glossiness workflow', () => {
    const extensions = { KHR_materials_pbrSpecularGlossiness: { diffuseTexture: { index: 0 } } };
    const result = gltfImportedMaterial({ extensions }, oneTexture, false);
    expect(result.textures).toEqual({ albedo_texture: 0 });
    expect(result.properties.texture_filter).toBe('3');
  });

  it('sets roughness and metallic to 1 when both specular-glossiness textures resolve', () => {
    const extensions = {
      KHR_materials_pbrSpecularGlossiness: {
        glossinessFactor: 0.2,
        diffuseTexture: { index: 0 },
        specularGlossinessTexture: { index: 1 },
      },
    };
    const { properties } = gltfImportedMaterial({ extensions }, { textures: [{}, {}] }, false);
    expect(properties).toMatchObject({ roughness: '1.0', metallic: '1.0' });
  });

  it('keeps the glossiness roughness when the specular-glossiness texture is missing (edge case)', () => {
    const extensions = {
      KHR_materials_pbrSpecularGlossiness: {
        glossinessFactor: 0.2,
        diffuseTexture: { index: 0 },
        specularGlossinessTexture: { index: 1 },
      },
    };
    const { properties } = gltfImportedMaterial({ extensions }, oneTexture, false);
    expect(properties.roughness).toBe('0.8');
    expect(properties).not.toHaveProperty('metallic');
  });

  it('throws when diffuseFactor does not hold four numbers', () => {
    const extensions = { KHR_materials_pbrSpecularGlossiness: { diffuseFactor: [1] } };
    expect(() => gltfImportedMaterial({ extensions }, {}, false)).toThrow(
      'expected 4 numbers in diffuseFactor, got 1'
    );
  });
});

describe('withRoughMetalImage', () => {
  const imported = { properties: { roughness: '1.0' }, textures: { albedo_texture: 0 } };

  it('binds the image to roughness through green and to metallic through blue', () => {
    expect(withRoughMetalImage(imported, 1, { roughness: true, metallic: true })).toEqual({
      properties: { roughness: '1.0', roughness_texture_channel: '1', metallic_texture_channel: '2' },
      textures: { albedo_texture: 0, roughness_texture: 1, metallic_texture: 1 },
    });
  });

  it('binds only the slot whose texels the image fills', () => {
    const { textures } = withRoughMetalImage(imported, 1, { roughness: true, metallic: false });
    expect(Object.keys(textures)).toEqual(['albedo_texture', 'roughness_texture']);
  });

  it('leaves the import as it is when the image fills no slot', () => {
    expect(withRoughMetalImage(imported, 1, { roughness: false, metallic: false })).toEqual(imported);
  });
});

describe('gltfDefaultMaterial', () => {
  it('is an all-default material without vertex colours', () => {
    expect(gltfDefaultMaterial(false)).toEqual({ properties: {}, textures: {} });
  });

  it('uses vertex colours as albedo when the primitive has COLOR_0', () => {
    expect(gltfDefaultMaterial(true).properties).toEqual({ vertex_color_use_as_albedo: 'true' });
  });

  it('is not metallic, unlike an imported material without factors', () => {
    expect(gltfDefaultMaterial(false).properties).not.toHaveProperty('metallic');
  });
});
