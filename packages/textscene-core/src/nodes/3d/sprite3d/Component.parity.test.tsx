/** Parity: SpriteBase3D flip, offset, centered, double_sided and transparent against Godot. */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseSprite3D } from './parser';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { TscnNode } from '../../../parser/types';
import { findMesh } from '../testing/reactThreeTestInstance';
import { quadUvWindow } from '../sprites/shared/testing/quadUvWindow';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';
import { patchedFragment } from '../../../r3f/testing/patchedFragment';
import { godotTextureFilterState } from '../../../resources/textures/godotTextureFilter';

const Sprite3D = registeredComponent('Sprite3D');

const heading = { type: 'node', attributes: { type: 'Sprite3D', name: 'S' } };
const TEX = 'res://sprite.png';

function node(raw: Record<string, string> = {}): TscnNode {
  return {
    rawProperties: {},
    name: 'S',
    type: 'Sprite3D',
    children: [],
    properties: parseSprite3D(heading, { texture: 'ExtResource("1")', ...raw }),
  };
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

async function render(raw: Record<string, string> = {}) {
  const fake = createFakeResourceLoader();
  const tex = new THREE.Texture();
  (tex as unknown as { image: { width: number; height: number } }).image = { width: 100, height: 50 };
  fake.textures.seed(TEX, tex);
  return ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={[]}
        externalResources={[{ id: '1', type: 'Texture2D', path: TEX }]}
      >
        <Sprite3D node={node(raw)} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

describe('Sprite3D parser parity', () => {
  it('defaults: centered/double_sided/transparent true, flip false', () => {
    const p = parseSprite3D(heading, {});
    expect([p.centered, p.double_sided, p.transparent]).toEqual([true, true, true]);
    expect([p.flip_h, p.flip_v]).toEqual([false, false]);
  });
  it('parses flip_h/flip_v/centered/double_sided/transparent', () => {
    const p = parseSprite3D(heading, {
      flip_h: 'true',
      flip_v: 'true',
      centered: 'false',
      double_sided: 'false',
      transparent: 'false',
    });
    expect([p.flip_h, p.flip_v, p.centered, p.double_sided, p.transparent]).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});

describe('Sprite3D render parity', () => {
  it('flip_h mirrors the quad UVs horizontally', async () => {
    const r = await render({ flip_h: 'true' });
    expect(quadUvWindow(findMesh(r.scene).geometry).repeat.x).toBe(-1);
  });

  it('flip_v mirrors the quad UVs vertically', async () => {
    const r = await render({ flip_v: 'true' });
    expect(quadUvWindow(findMesh(r.scene).geometry).repeat.y).toBe(-1);
  });

  it('leaves the window off the texture, so every material on the quad samples one frame', async () => {
    const r = await render({ flip_h: 'true', hframes: '2' });
    const map = (findMesh(r.scene).material as THREE.MeshBasicMaterial).map!;
    expect([map.repeat.toArray(), map.offset.toArray()]).toEqual([
      [1, 1],
      [0, 0],
    ]);
  });

  it('offset displaces the quad, a positive offset.y upwards', async () => {
    // image 100×50, pixel_size 0.01, offset (50, 20): Godot draws the 2D rect with its Y
    // unflipped (`sprite_3d.cpp:122-129`), so the centre moves to (0.5, 0.2).
    const r = await render({ offset: 'Vector2(50, 20)' });
    const geom = findMesh(r.scene).geometry;
    geom.computeBoundingBox();
    const c = geom.boundingBox!.getCenter(new THREE.Vector3());
    expect([c.x, c.y].map((v) => Math.round(v * 1e5) / 1e5)).toEqual([0.5, 0.2]);
  });

  it('modulate is converted sRGB→linear before the material (#6 parity with Sprite2D)', async () => {
    const r = await render({ modulate: 'Color(0.5, 0.5, 0.5, 1)' });
    const color = (findMesh(r.scene).material as THREE.MeshBasicMaterial).color;
    expect(color.r).toBeCloseTo(srgbToLinear(0.5), 4); // ≈ 0.214, not 0.5
  });

  it('region_rect + hframes subdivide the region (compose, not exclusive) (#16 parity)', async () => {
    // image 100×50, region (0,0,40,20), hframes=2 → frame UV width (40/100)/2 = 0.2;
    // quad width = (40/2) * pixel_size 0.01 = 0.2.
    const r = await render({
      region_enabled: 'true',
      region_rect: 'Rect2(0, 0, 40, 20)',
      hframes: '2',
    });
    const mesh = findMesh(r.scene);
    expect(quadUvWindow(mesh.geometry).repeat.x).toBeCloseTo(0.2, 5);
    const geom = mesh.geometry;
    geom.computeBoundingBox();
    const size = geom.boundingBox!.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(0.2, 5);
  });

  it('double_sided=false → FrontSide material', async () => {
    const r = await render({ double_sided: 'false' });
    expect((findMesh(r.scene).material as THREE.Material).side).toBe(THREE.FrontSide);
  });

  it('transparent=false → material.transparent === false', async () => {
    const r = await render({ transparent: 'false' });
    expect((findMesh(r.scene).material as THREE.Material).transparent).toBe(false);
  });

  it('opaque sprite (transparent=false, alpha_cut DISABLED) writes depth', async () => {
    // An opaque quad must write depth to sort and occlude correctly against other opaque geometry,
    // which the disabled alpha-cut otherwise leaves false.
    const r = await render({ transparent: 'false' });
    expect((findMesh(r.scene).material as THREE.Material).depthWrite).toBe(true);
  });

  it('default (transparent) sprite keeps depthWrite=false on the blended path', async () => {
    const r = await render({ modulate: 'Color(1, 1, 1, 0.5)' });
    expect((findMesh(r.scene).material as THREE.Material).depthWrite).toBe(false);
  });

  it('centered=false puts the bottom-left corner of the quad on the origin', async () => {
    // image 100×50, pixel_size 0.01: width 1 and height 0.5, so the centre is (0.5, 0.25).
    const r = await render({ centered: 'false' });
    const geom = findMesh(r.scene).geometry;
    geom.computeBoundingBox();
    const center = geom.boundingBox!.getCenter(new THREE.Vector3());
    expect([center.x, center.y]).toEqual([0.5, 0.25]);
  });
});

/**
 * `get_material_for_2d` (`material.cpp:3021`) builds the sprite's whole
 * material from node properties; these are the ones that reach three.
 */
describe('Sprite3D material-property parity', () => {
  it('no_depth_test disables depth testing', async () => {
    // `set_flag(FLAG_DISABLE_DEPTH_TEST, p_no_depth)` (`material.cpp:3051`)
    // emits `render_mode depth_test_disabled` (`material.cpp:863-864`).
    const r = await render({ no_depth_test: 'true' });
    expect((findMesh(r.scene).material as THREE.Material).depthTest).toBe(false);
  });

  it('keeps depth testing on by default', async () => {
    const r = await render();
    expect((findMesh(r.scene).material as THREE.Material).depthTest).toBe(true);
  });

  it('is unlit by default — FLAG_SHADED starts false', async () => {
    const r = await render();
    const material = findMesh(r.scene).material as THREE.Material;
    expect((material as THREE.MeshBasicMaterial).isMeshBasicMaterial).toBe(true);
  });

  it('shaded mounts a lit material carrying the same map', async () => {
    // `set_shading_mode(p_shaded ? SHADING_MODE_PER_PIXEL : SHADING_MODE_UNSHADED)`
    // (`material.cpp:3045`).
    const r = await render({ shaded: 'true' });
    const material = findMesh(r.scene).material as THREE.MeshStandardMaterial;
    expect(material.isMeshStandardMaterial).toBe(true);
    expect(material.map).toBeTruthy();
  });

  it("shaded uses the sprite material's own metallic and roughness", async () => {
    // `material_set_param(material, "metallic", 0.0)` / `"roughness", 1.0`
    // (`sprite_3d.cpp:721-722`).
    const r = await render({ shaded: 'true' });
    const material = findMesh(r.scene).material as THREE.MeshStandardMaterial;
    expect([material.metalness, material.roughness]).toEqual([0, 1]);
  });

  it('texture_filter NEAREST samples the composed texture unfiltered', async () => {
    // `set_texture_filter(p_filter)` (`material.cpp:3055`); row 0 of the sampler
    // table in `resources/textures/godotTextureFilter.ts`.
    const r = await render({ texture_filter: '0' });
    const map = (findMesh(r.scene).material as THREE.MeshBasicMaterial).map!;
    expect([map.magFilter, map.minFilter]).toEqual([THREE.NearestFilter, THREE.NearestFilter]);
    expect([map.generateMipmaps, map.anisotropy]).toEqual([false, 1]);
  });

  it('texture_filter LINEAR_..._ANISOTROPIC raises anisotropy', async () => {
    // Row 5: the anisotropy ceiling the sampler table pins.
    const r = await render({ texture_filter: '5' });
    const map = (findMesh(r.scene).material as THREE.MeshBasicMaterial).map!;
    expect([map.magFilter, map.minFilter]).toEqual([THREE.LinearFilter, THREE.LinearMipmapLinearFilter]);
    expect([map.generateMipmaps, map.anisotropy]).toEqual([true, godotTextureFilterState(5).anisotropy]);
  });

  it.each([
    ['LINEAR_WITH_MIPMAPS (the default)', undefined],
    ['shaded', { shaded: 'true' }],
  ])('texture_mipmap_bias reaches a %s sprite, which samples mip levels', async (_, raw) => {
    const r = await render(raw);

    expect(patchedFragment(findMesh(r.scene).material as THREE.Material)).toContain(
      'godotMipmapBiased( map,'
    );
  });

  it('texture_mipmap_bias does not reach a LINEAR sprite, which has no mip levels', async () => {
    const r = await render({ texture_filter: '1' });

    expect(patchedFragment(findMesh(r.scene).material as THREE.Material)).not.toContain('godotMipmapBias');
  });
});
