/**
 * `buildMaterial`, the imperative adapter's contract. Inputs are raw Godot
 * property strings, so decode and build run together, as in the resource pipeline.
 */

import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { buildMaterial } from './buildMaterial.testkit';
import { decodeStandardMaterial3D } from './decode';
import { parseStandardMaterial3DScalars } from './scalars.testkit';
import type { ResolvedTextures } from './types';
import { DRAWN_OPAQUE_PREPASS, opaquePrepassOf } from '../../../r3f/materials/opaquePrepass';
import { heightmapSampledBy, patchedFragment, patchedUniforms } from '../../../r3f/testing/patchedFragment';

/** The energy the compiled ADD patch adds the emission texture at. */
function addedTextureEnergy(material: THREE.Material): number | undefined {
  return patchedUniforms(material)['godotEmissionTextureEnergy']?.value as number | undefined;
}

function build(properties: Record<string, string>, textures?: ResolvedTextures): THREE.MeshStandardMaterial {
  return buildMaterial(parseStandardMaterial3DScalars(properties), textures) as THREE.MeshStandardMaterial;
}

/**
 * A texture as the loader hands it out: tagged `SRGBColorSpace` before any slot is known
 * (`resources/formats/image/textureProcessing.ts`). From three's own default, a raw slot
 * would pass without being bound.
 */
function loadedTexture(): THREE.Texture {
  const texture = new THREE.Texture();
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * What a raw slot's binding produces. Godot samples normal, roughness, metallic, AO and
 * heightmap without `source_color` (`scene/resources/material.cpp:1092,1030,1024,1128,1172`),
 * so the sRGB tag comes off a clone of the shared loader entry, which keeps its `source`.
 */
function expectBoundRaw(map: THREE.Texture | null | undefined, from: THREE.Texture): void {
  expect(map).toBeTruthy();
  expect(map!.source).toBe(from.source);
  expect(map!.colorSpace).toBe(THREE.NoColorSpace);
}

describe('the imperative adapter — scalar base', () => {
  it('creates a MeshStandardMaterial', () => {
    expect(build({ albedo_color: 'Color(1, 0, 0, 1)' })).toBeInstanceOf(THREE.MeshStandardMaterial);
  });

  it('sets color from albedo_color', () => {
    const material = build({ albedo_color: 'Color(1, 0, 0, 1)' });
    expect(material.color.r).toBe(1);
    expect(material.color.g).toBe(0);
    expect(material.color.b).toBe(0);
  });

  it('does NOT force transparency from albedo alpha alone', () => {
    // `_update_shader` emits `ALPHA *= albedo.a * albedo_tex.a` only when transparency
    // is not DISABLED, so an alpha < 1 on an opaque material never reaches Godot's blend.
    const material = build({ albedo_color: 'Color(1, 1, 1, 0.5)' });
    expect(material.transparent).toBe(false);
    expect(material.depthWrite).toBe(true);
    // A geometry instance's `transparency` can still move this surface to the blended pass, where
    // Godot's alpha holds no albedo term.
    expect(material.opacity).toBe(1);
  });

  it('blends when transparency = 1 (ALPHA), and gives up depth writes', () => {
    const material = build({ transparency: '1', albedo_color: 'Color(1, 1, 1, 0.5)' });
    expect(material.transparent).toBe(true);
    expect(material.opacity).toBe(0.5);
    expect(material.depthWrite).toBe(false);
  });

  it('hands the depth of DEPTH_PRE_PASS (mode 4) to the depth prepass', () => {
    const material = build({ transparency: '4' });
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(opaquePrepassOf(material)).toBe(DRAWN_OPAQUE_PREPASS);
  });

  it('turns ALPHA_SCISSOR (mode 2) into an opaque alphaTest cutout', () => {
    const material = build({ transparency: '2', alpha_scissor_threshold: '0.3' });
    expect(material.alphaTest).toBeCloseTo(0.3, 5);
    expect(material.transparent).toBe(false);
    expect(material.depthWrite).toBe(true);
  });

  it('defaults the scissor threshold to Godot’s 0.5', () => {
    expect(build({ transparency: '2' }).alphaTest).toBeCloseTo(0.5, 5);
  });

  it('does not set transparency when alpha = 1', () => {
    const material = build({ albedo_color: 'Color(1, 0, 0, 1)' });
    expect(material.transparent).toBe(false);
    expect(material.opacity).toBe(1);
  });

  it('sets metalness and roughness', () => {
    const material = build({ metallic: '0.8', roughness: '0.3' });
    expect(material.metalness).toBe(0.8);
    expect(material.roughness).toBe(0.3);
  });

  it('converts a mid-tone albedo sRGB → linear', () => {
    // Godot's sRGB 0.5 → linear ≈ 0.214. This asserts the conversion happened.
    const material = build({
      albedo_color: 'Color(0.5, 0.5, 0.5, 1)',
      metallic: '0.7',
      roughness: '0.2',
    });
    expect(material.color.r).toBeCloseTo(0.21404, 4);
    expect(material.color.g).toBeCloseTo(0.21404, 4);
    expect(material.color.b).toBeCloseTo(0.21404, 4);
    expect(material.metalness).toBe(0.7);
    expect(material.roughness).toBe(0.2);
  });

  it('converts the brown table albedo from the Hallway scene', () => {
    const material = build({ albedo_color: 'Color(0.545098, 0.270588, 0.0745098, 1)' });
    expect(material.color.r).toBeCloseTo(0.25818, 3);
    expect(material.color.g).toBeCloseTo(0.05951, 3);
    expect(material.color.b).toBeCloseTo(0.00651, 3);
    // The linear values are strictly below the sRGB inputs for mid-tones.
    expect(material.color.r).toBeLessThan(0.545098);
    expect(material.color.g).toBeLessThan(0.270588);
  });

  it('leaves the sRGB fixed points alone (gold albedo)', () => {
    const material = build({ albedo_color: 'Color(1, 0.843137, 0, 1)' });
    expect(material.color.r).toBe(1);
    expect(material.color.g).toBeCloseTo(0.67954, 4);
    expect(material.color.b).toBe(0);
  });

  it('carries an HDR albedo past 1 instead of clamping it', () => {
    // `albedo_color` has no PROPERTY_HINT_RANGE and `Color::srgb_to_linear`
    // extrapolates, so Color(2.33575, 3.29442, 3.29442, 1) is meant to cross the glow
    // bright pass. Clamping to 1 greys it out.
    const material = build({ albedo_color: 'Color(2.33575, 3.29442, 3.29442, 1)' });
    expect(material.color.r).toBeGreaterThan(1);
    expect(material.color.g).toBeGreaterThan(material.color.r);
  });

  it('builds from an empty property bag (all Godot defaults)', () => {
    const material = build({});
    expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(material.color.getHex()).toBe(0xffffff);
    expect(material.metalness).toBe(0);
    expect(material.roughness).toBe(1);
    expect(material.side).toBe(THREE.FrontSide);
    expect(material.blending).toBe(THREE.NormalBlending);
  });

  it('clamps metallic and roughness to their 0..1 hints', () => {
    const over = build({ metallic: '3', roughness: '9' });
    expect(over.metalness).toBe(1);
    expect(over.roughness).toBe(1);
    const under = build({ metallic: '-1', roughness: '-2' });
    expect(under.metalness).toBe(0);
    expect(under.roughness).toBe(0);
  });

  it('handles zero and max metallic / roughness', () => {
    expect(build({ metallic: '0', roughness: '0' }).metalness).toBe(0);
    expect(build({ metallic: '1', roughness: '1' }).roughness).toBe(1);
  });

  it('reads vertex_color_use_as_albedo', () => {
    expect(build({}).vertexColors).toBe(false);
    expect(build({ vertex_color_use_as_albedo: 'true' }).vertexColors).toBe(true);
  });
});

describe('the imperative adapter — alpha pass and depth state', () => {
  it('carries a blend-mode-only alpha pass onto the material', () => {
    // `blend_mode_uses_blend_alpha`: an additive material renders in Godot's
    // alpha pass with no `transparency` authored, and under the default
    // OPAQUE_ONLY depth mode it writes no depth there.
    const material = build({ blend_mode: '1' });
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.blending).toBe(THREE.CustomBlending);
  });

  it('keeps a refractive surface opaque and depth-writing', () => {
    // Godot's refraction branch forces `ALPHA = 1.0` and `DEPTH_DRAW_ALWAYS`, so
    // the authored albedo alpha does not fade it.
    const material = buildMaterial(
      parseStandardMaterial3DScalars({
        transparency: '1',
        albedo_color: 'Color(0.42, 0.51, 0.62, 0.627451)',
        refraction_enabled: 'true',
      })
    ) as THREE.MeshPhysicalMaterial;
    expect(material.opacity).toBe(1);
    expect(material.depthWrite).toBe(true);
    expect(material.transparent).toBe(true);
    expect(material.transmission).toBeCloseTo(1 - 0.627451, 6);
  });

  it('applies depth_draw_mode and no_depth_test', () => {
    expect(build({ depth_draw_mode: '2' }).depthWrite).toBe(false);
    expect(build({ transparency: '1', depth_draw_mode: '1' }).depthWrite).toBe(true);
    const noTest = build({ no_depth_test: 'true' });
    expect(noTest.depthTest).toBe(false);
    expect(noTest.depthWrite).toBe(false);
  });

  it('leaves depth testing on for an ordinary material', () => {
    expect(build({}).depthTest).toBe(true);
  });
});

describe('the imperative adapter — cull_mode', () => {
  it('maps Godot CULL_BACK (default) to FrontSide', () => {
    expect(build({}).side).toBe(THREE.FrontSide);
    expect(build({ cull_mode: '0' }).side).toBe(THREE.FrontSide);
  });

  it('maps CULL_FRONT to BackSide and CULL_DISABLED to DoubleSide', () => {
    expect(build({ cull_mode: '1' }).side).toBe(THREE.BackSide);
    expect(build({ cull_mode: '2' }).side).toBe(THREE.DoubleSide);
  });
});

describe('the imperative adapter — shading_mode', () => {
  it('renders shading_mode 0 (UNSHADED) as a MeshBasicMaterial', () => {
    const material = buildMaterial(parseStandardMaterial3DScalars({ shading_mode: '0' }));
    expect(material).toBeInstanceOf(THREE.MeshBasicMaterial);
  });

  it('keeps the albedo map on the unshaded material', () => {
    const texture = loadedTexture();
    const material = buildMaterial(parseStandardMaterial3DScalars({ shading_mode: '0' }), {
      albedo_texture: texture,
    }) as THREE.MeshBasicMaterial;
    expect(material.map!.source).toBe(texture.source);
  });

  it('drops emission on the unshaded material (Godot never reads it there)', () => {
    const material = buildMaterial(
      parseStandardMaterial3DScalars({
        shading_mode: '0',
        emission_enabled: 'true',
        emission: 'Color(1, 0, 0, 1)',
      })
    ) as THREE.MeshBasicMaterial & { emissive?: THREE.Color };
    expect(material.emissive).toBeUndefined();
  });
});

describe('the imperative adapter — physical-only features', () => {
  it('upgrades to MeshPhysicalMaterial for clearcoat', () => {
    const material = buildMaterial(
      parseStandardMaterial3DScalars({ clearcoat_enabled: 'true' })
    ) as THREE.MeshPhysicalMaterial;
    expect(material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(material.clearcoat).toBe(1);
    expect(material.clearcoatRoughness).toBe(0.5);
  });

  it('maps rim to sheen and rim_tint to a sheen colour', () => {
    const material = buildMaterial(
      parseStandardMaterial3DScalars({
        rim_enabled: 'true',
        rim: '0.5',
        rim_tint: '1',
        albedo_color: 'Color(1, 0, 0, 1)',
      })
    ) as THREE.MeshPhysicalMaterial;
    expect(material.sheen).toBe(0.5);
    // rim_tint 1 pulls the highlight all the way to the albedo.
    expect(material.sheenColor.r).toBeCloseTo(1, 5);
    expect(material.sheenColor.g).toBeCloseTo(0, 5);
  });

  it('maps refraction to transmission + thickness', () => {
    const material = buildMaterial(
      parseStandardMaterial3DScalars({
        refraction_enabled: 'true',
        refraction_scale: '0.2',
        albedo_color: 'Color(1, 1, 1, 0)',
      })
    ) as THREE.MeshPhysicalMaterial;
    expect(material.transmission).toBe(1);
    expect(material.thickness).toBeCloseTo(0.2, 5);
  });

  it('draws a negative anisotropy with the program of a positive one', () => {
    const build = (anisotropy: string) =>
      buildMaterial(parseStandardMaterial3DScalars({ anisotropy_enabled: 'true', anisotropy }));
    expect(patchedFragment(build('-0.75'))).toBe(patchedFragment(build('0.75')));
  });

  it('stays a MeshStandardMaterial when every physical flag is off', () => {
    expect(
      buildMaterial(parseStandardMaterial3DScalars({ clearcoat: '1', rim: '1', anisotropy: '1' }))
    ).toBeInstanceOf(THREE.MeshStandardMaterial);
  });
});

describe('the imperative adapter — blend modes', () => {
  it('leaves the default MIX on NormalBlending', () => {
    expect(build({}).blending).toBe(THREE.NormalBlending);
  });

  it("blends ADD with Godot's factors", () => {
    expect(build({ blend_mode: '1' })).toMatchObject({
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.SrcAlphaFactor,
      blendDstAlpha: THREE.OneFactor,
    });
  });

  it('spells MUL out, as three has no non-premultiplied preset for it', () => {
    expect(build({ blend_mode: '3' })).toMatchObject({
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
    });
  });

  it('gives SUB the ported reverse-subtract factors, not a preset', () => {
    const material = build({ blend_mode: '2' });
    expect(material.blending).toBe(THREE.CustomBlending);
    expect(material.blendEquation).toBe(THREE.ReverseSubtractEquation);
    expect(material.blendSrc).toBe(THREE.SrcAlphaFactor);
    expect(material.blendDst).toBe(THREE.OneFactor);
    expect(material.blendEquationAlpha).toBe(THREE.ReverseSubtractEquation);
    expect(material.blendSrcAlpha).toBe(THREE.SrcAlphaFactor);
    expect(material.blendDstAlpha).toBe(THREE.OneFactor);
  });

  it('gives PREMULT_ALPHA the real factors without premultiplying in-shader', () => {
    const material = build({ blend_mode: '4' });
    expect(material.blending).toBe(THREE.CustomBlending);
    expect(material.blendSrc).toBe(THREE.OneFactor);
    expect(material.blendDst).toBe(THREE.OneMinusSrcAlphaFactor);
    // three's `premultipliedAlpha` would run `gl_FragColor.rgb *= a` on a source
    // Godot already premultiplied: a double-apply, so it stays off.
    expect(material.premultipliedAlpha).toBe(false);
  });

  it('leaves three’s own factor defaults in place for a preset mode', () => {
    // The factor fields are omitted rather than passed as `undefined`, which
    // three would warn about and R3F would assign straight onto the material.
    const material = build({ blend_mode: '1' });
    expect(material.blendEquation).toBe(THREE.AddEquation);
    expect(material.blendSrc).toBe(THREE.SrcAlphaFactor);
  });
});

describe('the imperative adapter — texture slots', () => {
  it('applies the albedo map', () => {
    const texture = loadedTexture();
    const material = build({}, { albedo_texture: texture });
    expect(material.map!.source).toBe(texture.source);
  });

  it('tiles a clamped arriving texture for the default material', () => {
    // The loader ships three's clamp default. A default StandardMaterial3D asks
    // for Repeat (Godot's `texture_repeat`), so a clamped arrival must end
    // Repeat on the map slot or a surface whose UVs leave 0..1 smears its edge
    // texel into stripes. The shared entry stays clamp for a 2D consumer.
    const texture = loadedTexture();
    const material = build({}, { albedo_texture: texture });
    expect(material.map).not.toBe(texture);
    expect(material.map!.wrapS).toBe(THREE.RepeatWrapping);
    expect(material.map!.wrapT).toBe(THREE.RepeatWrapping);
    expect(texture.wrapS).toBe(THREE.ClampToEdgeWrapping);
  });

  it('applies the normal map', () => {
    const texture = loadedTexture();
    const on = build(
      { normal_enabled: 'true', normal_texture: 'ExtResource("1")' },
      { normal_texture: texture }
    );
    expectBoundRaw(on.normalMap, texture);
  });

  it('applies every slot it is handed — the feature gates are the decode’s', () => {
    // Godot's `if (features[FEATURE_NORMAL_MAPPING])` gate lives in the decode's slot
    // enumeration (`decode.test.ts`), so an unflagged slot never reaches here.
    // Re-gating here would split this adapter from the reactive one.
    const texture = loadedTexture();
    const properties = { normal_texture: 'ExtResource("1")' };
    const scalars = parseStandardMaterial3DScalars(properties);
    expect(decodeStandardMaterial3D(properties).textureSlots).toEqual({});
    expectBoundRaw(
      (
        buildMaterial(scalars, {
          normal_texture: texture,
        }) as THREE.MeshStandardMaterial
      ).normalMap,
      texture
    );
  });

  it('applies the metallic and roughness maps', () => {
    const texture = loadedTexture();
    const material = build({}, { metallic_texture: texture, roughness_texture: texture });
    expectBoundRaw(material.metalnessMap, texture);
    expectBoundRaw(material.roughnessMap, texture);
  });

  it('applies the AO map', () => {
    const texture = loadedTexture();
    expectBoundRaw(build({ ao_enabled: 'true' }, { ao_texture: texture }).aoMap, texture);
  });

  it('applies the emission map', () => {
    const texture = loadedTexture();
    const material = build({ emission_enabled: 'true' }, { emission_texture: texture });
    expect(material.emissiveMap!.source).toBe(texture.source);
  });

  it('adds an emission texture at its energy over Godot’s default black colour', () => {
    // ADD is `(emission + tex) * energy` (`material.cpp:1788`), so a black colour leaves the
    // texture's own term, which the program adds at the recorded energy.
    const material = build(
      { emission_enabled: 'true', emission_energy_multiplier: '2' },
      { emission_texture: loadedTexture() }
    );
    expect(material.emissive.getHex()).toBe(0x000000);
    expect(addedTextureEnergy(material)).toBe(2);
  });

  it('adds an emission texture to a lit colour, not multiplies it', () => {
    const material = build(
      { emission_enabled: 'true', emission: 'Color(1, 0, 0, 1)', emission_energy_multiplier: '3' },
      { emission_texture: loadedTexture() }
    );
    expect(material.emissive.getHex()).toBe(0xff0000);
    expect(material.emissiveIntensity).toBe(3);
    expect(addedTextureEnergy(material)).toBe(3);
    expect(patchedFragment(material)).toContain('totalEmissiveRadiance += emissiveColor.rgb');
  });

  it('multiplies an emission texture under MULTIPLY, adding nothing (edge case)', () => {
    const material = build(
      { emission_enabled: 'true', emission: 'Color(1, 0, 0, 1)', emission_operator: '1' },
      { emission_texture: loadedTexture() }
    );
    expect(patchedFragment(material)).not.toContain('godotEmissionTextureEnergy');
  });

  it('binds the heightmap texture for the parallax shift and moves no vertex', () => {
    const texture = loadedTexture();
    const on = build({ heightmap_enabled: 'true' }, { heightmap_texture: texture });
    expectBoundRaw(heightmapSampledBy(on), texture);
    expect(on.displacementMap).toBeNull();
  });

  it('samples no heightmap with the feature off (edge case)', () => {
    expect(heightmapSampledBy(build({}, { heightmap_texture: loadedTexture() }))).toBeNull();
  });

  it('applies albedo and normal together', () => {
    const albedo = loadedTexture();
    const normal = loadedTexture();
    const material = build(
      { normal_enabled: 'true', normal_texture: 'ExtResource("2")' },
      { albedo_texture: albedo, normal_texture: normal }
    );
    expect(material.map!.source).toBe(albedo.source);
    expectBoundRaw(material.normalMap, normal);
  });

  it('tolerates an enabled feature with no texture', () => {
    expect(() => build({ emission_enabled: 'true', normal_enabled: 'true' })).not.toThrow();
    expect(build({ emission_enabled: 'true' }).emissiveMap).toBeNull();
  });

  it('treats a null slot as empty', () => {
    expect(build({}, { albedo_texture: null }).map).toBeNull();
  });

  it('applies the anisotropy flowmap it is handed', () => {
    // Godot's `texture_flowmap` (`scene/resources/material.cpp:1122`) is three's
    // `anisotropyMap`, on MeshPhysicalMaterial alone. The loader declines to fetch one,
    // but a caller holding a repacked flowmap gets it applied like every other slot.
    const texture = loadedTexture();
    const material = buildMaterial(
      parseStandardMaterial3DScalars({ anisotropy_enabled: 'true', anisotropy: '0.6' }),
      { anisotropy_flowmap: texture }
    ) as THREE.MeshPhysicalMaterial;
    expectBoundRaw(material.anisotropyMap, texture);
  });
});

describe('the imperative adapter — UV transform (uv1_scale / uv1_offset)', () => {
  it('maps uv1_scale straight onto a cloned texture’s repeat', () => {
    const texture = loadedTexture();
    const material = build({ uv1_scale: 'Vector3(0.5, 0.5, 0.5)' }, { albedo_texture: texture });

    expect(material.map).not.toBe(texture);
    expect(material.map!.repeat.x).toBe(0.5);
    expect(material.map!.repeat.y).toBe(0.5);
    expect(material.map!.wrapS).toBe(THREE.RepeatWrapping);
    expect(material.map!.wrapT).toBe(THREE.RepeatWrapping);
    // The shared source comes back untouched.
    expect(texture.repeat.x).toBe(1);
    expect(texture.repeat.y).toBe(1);
  });

  it('honours a non-integer scale', () => {
    const texture = loadedTexture();
    const material = build({ uv1_scale: 'Vector3(2.4, 2.4, 2.4)' }, { albedo_texture: texture });
    expect(material.map!.repeat.x).toBeCloseTo(2.4, 5);
    expect(material.map!.repeat.y).toBeCloseTo(2.4, 5);
    expect(texture.repeat.x).toBe(1);
  });

  it('honours uv1_offset, which the .tres path used to hard-code to zero', () => {
    const texture = loadedTexture();
    const material = build({ uv1_offset: 'Vector3(0.25, 0.5, 0)' }, { albedo_texture: texture });
    expect(material.map).not.toBe(texture);
    expect(material.map!.offset.x).toBeCloseTo(0.25, 5);
    expect(material.map!.offset.y).toBeCloseTo(0.5, 5);
  });

  it('applies the transform to every slot the material carries', () => {
    const texture = loadedTexture();
    const material = build(
      {
        uv1_scale: 'Vector3(0.25, 0.5, 1)',
        normal_enabled: 'true',
        normal_texture: 'ExtResource("2")',
      },
      { albedo_texture: texture, normal_texture: texture, metallic_texture: texture }
    );
    for (const map of [material.map, material.normalMap, material.metalnessMap]) {
      expect(map!.repeat.x).toBe(0.25);
      expect(map!.repeat.y).toBe(0.5);
      expect(map!.wrapS).toBe(THREE.RepeatWrapping);
    }
  });

  it('applies the transform to roughness, AO and emission slots too', () => {
    const texture = loadedTexture();
    const material = build(
      {
        uv1_scale: 'Vector3(0.5, 0.5, 0.5)',
        ao_enabled: 'true',
        emission_enabled: 'true',
      },
      { roughness_texture: texture, ao_texture: texture, emission_texture: texture }
    );
    for (const map of [material.roughnessMap, material.aoMap, material.emissiveMap]) {
      expect(map).not.toBe(texture);
      expect(map!.repeat.x).toBe(0.5);
      expect(map!.repeat.y).toBe(0.5);
    }
  });

  it('reads the x and y axes independently and ignores z', () => {
    const texture = loadedTexture();
    const material = build({ uv1_scale: 'Vector3(0.5, 2.0, 999)' }, { albedo_texture: texture });
    expect(material.map!.repeat.x).toBe(0.5);
    expect(material.map!.repeat.y).toBe(2.0);
  });

  it('adds no tiling for an identity transform, yet still tiles under the default', () => {
    // An identity scale asks for no transform. A default material still asks for
    // Repeat, which is `texture_repeat`'s business, so a clamped arrival clones
    // to tile at scale 1.
    const texture = loadedTexture();
    const material = build({ uv1_scale: 'Vector3(1, 1, 1)' }, { albedo_texture: texture });
    expect(material.map!.repeat.x).toBe(1);
    expect(material.map!.wrapS).toBe(THREE.RepeatWrapping);
    expect(texture.repeat.x).toBe(1);
  });

  it('adds no tiling when no transform is authored', () => {
    // The default Repeat wrapping on a clamped arrival is covered under texture
    // slots. This checks only that no `uv1_scale` leaves the scale at 1.
    const texture = loadedTexture();
    const material = build({}, { albedo_texture: texture });
    expect(material.map!.repeat.x).toBe(1);
    expect(texture.repeat.x).toBe(1);
  });

  it('does not crash for a transform with no textures', () => {
    expect(() => build({ uv1_scale: 'Vector3(0.5, 0.5, 0.5)' })).not.toThrow();
  });

  it('survives extreme scales', () => {
    const big = build({ uv1_scale: 'Vector3(1000, 1000, 1)' }, { albedo_texture: loadedTexture() });
    expect(big.map!.repeat.x).toBe(1000);
    const small = build({ uv1_scale: 'Vector3(0.01, 0.01, 1)' }, { albedo_texture: loadedTexture() });
    expect(small.map!.repeat.x).toBe(0.01);
    expect(small.map!.wrapS).toBe(THREE.RepeatWrapping);
  });

  it('clamps its own copy when the material turns texture_repeat off', () => {
    // A material authoring `texture_repeat = false` over a texture that already
    // tiles must diverge and clamp its own copy, or its atlas wraps to the
    // opposite edge where Godot clamps. The loader hands out a clamped entry
    // (ADR-0044), so the test seeds the tiled arrival directly.
    const texture = loadedTexture();
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;

    const material = build({ texture_repeat: 'false' }, { albedo_texture: texture });

    expect(material.map).not.toBe(texture);
    expect(material.map!.wrapS).toBe(THREE.ClampToEdgeWrapping);
    expect(material.map!.wrapT).toBe(THREE.ClampToEdgeWrapping);
    expect(texture.wrapS).toBe(THREE.RepeatWrapping);
  });

  it('keeps the transform alongside every other scalar', () => {
    const texture = loadedTexture();
    const material = build(
      {
        albedo_color: 'Color(1, 0, 0, 1)',
        metallic: '0.8',
        roughness: '0.2',
        uv1_scale: 'Vector3(0.5, 0.5, 0.5)',
      },
      { albedo_texture: texture }
    );
    expect(material.map!.repeat.x).toBe(0.5);
    expect(material.color.r).toBe(1);
    expect(material.metalness).toBe(0.8);
    expect(material.roughness).toBe(0.2);
  });
});

describe('the imperative adapter — vertex colours', () => {
  /** three declares the slot on ShaderMaterial only, so its type is not on the base. */
  function colorDefault(material: THREE.Material): number[] | undefined {
    return (material as { defaultAttributeValues?: Record<string, number[]> }).defaultAttributeValues?.color;
  }

  it('reads COLOR as white on a mesh that supplies none', () => {
    // Godot's default COLOR vertex buffer is (1,1,1,1): mesh_storage.cpp:86-97.
    const material = build({ vertex_color_use_as_albedo: 'true' });
    expect(material.vertexColors).toBe(true);
    expect(colorDefault(material)).toEqual([1, 1, 1]);
  });

  it('keeps that default through the per-consumer clone', () => {
    // Every GLB instance clones its materials (glbProcessing.cloneWithMaterials).
    expect(colorDefault(build({ vertex_color_use_as_albedo: 'true' }).clone())).toEqual([1, 1, 1]);
  });
});
