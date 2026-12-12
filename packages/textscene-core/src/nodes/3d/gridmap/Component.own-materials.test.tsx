/**
 * <GridMap> tiles whose ArrayMesh `.tres` carries its own surface materials as
 * `[sub_resource]`s. GridMap feeds each of `ArrayMeshResource.materialPaths` into its
 * surface's `SurfaceMaterialSlot`, which loads it as any material, so the **Sub-resource path**
 * seam needs no per-consumer case.
 */
import { describe, expect, it } from 'vitest';
import type { Mesh } from 'three';
import { texture2DPlaceholder } from '../../../resources/textures/texture2DPlaceholder';
import {
  albedoHex,
  drawsGodotDefaultMaterial,
  samplerTextures,
  uniformScalar,
} from '../testing/surfaceUniforms';
import { drawnMaterials, renderInstancedTile } from './testing/gridMapCorpus';

describe('<GridMap> tile with the ArrayMesh’s own surface material', () => {
  it('tints the instanced tile with the material inside the tile mesh’s .tres', async () => {
    const tile = await renderInstancedTile({
      materialLines: 'albedo_color = Color(0, 1, 0, 1)\nroughness = 0.25',
    });
    const [material] = drawnMaterials(tile);
    // Straight off the sub-resource body: Color(0, 1, 0, 1) and roughness 0.25.
    expect(albedoHex(material!)).toBe('00ff00');
    expect(uniformScalar(material!, 'roughness')).toBe(0.25);
  });
});

describe('<GridMap> tile of two surfaces', () => {
  it('draws each surface with its own material', async () => {
    const tile = await renderInstancedTile({
      materialLines: 'albedo_color = Color(1, 0, 0, 1)',
      secondMaterialLines: 'albedo_color = Color(0, 0, 1, 1)',
    });
    expect(drawnMaterials(tile).map(albedoHex)).toEqual(['ff0000', '0000ff']);
  });

  it("draws Godot's default material on a surface that names none, beside one that does", async () => {
    const [unset, blue] = drawnMaterials(
      await renderInstancedTile({ secondMaterialLines: 'albedo_color = Color(0, 0, 1, 1)' })
    );
    expect(drawsGodotDefaultMaterial(unset!)).toBe(true);
    expect(albedoHex(blue!)).toBe('0000ff');
  });
});

/** A ViewportTexture in the tile material, which Godot sets up only through local holders. */
const LOCAL_VIEWPORT_TILE = {
  subResources: `[sub_resource type="ViewportTexture" id="Viewport"]
viewport_path = NodePath("SubViewport")

`,
  materialLines: 'resource_local_to_scene = true\nalbedo_texture = SubResource("Viewport")',
  meshLines: 'resource_local_to_scene = true',
};

/** The name of each texture the tile's albedo sampler reads: a bound copy keeps its source's. */
const albedoTextureNames = (tile: Mesh) =>
  samplerTextures(drawnMaterials(tile)[0]!, 'texture_albedo').map((texture) => texture.name);

describe('<GridMap> tile material with a ViewportTexture', () => {
  /**
   * The MeshLibrary is the node's property, so Godot sets up the tile material only through a
   * library that is local to scene (`core/io/resource.cpp:497-503`).
   */
  it("draws Godot's placeholder when the library is not local to scene", async () => {
    const tile = await renderInstancedTile(LOCAL_VIEWPORT_TILE);
    expect(albedoTextureNames(tile)).toEqual([texture2DPlaceholder().name]);
  });

  it('looks the viewport up when the library is local to scene, so a missing one draws no placeholder', async () => {
    const tile = await renderInstancedTile({
      ...LOCAL_VIEWPORT_TILE,
      itemLines: 'resource_local_to_scene = true',
    });
    expect(albedoTextureNames(tile)).not.toContain(texture2DPlaceholder().name);
  });
});
