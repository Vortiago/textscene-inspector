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
import { shaderTextOf, uniformScalar } from '../testing/surfaceUniforms';
import { sampledTexture, untilTranslated } from '../testing/translatedMaterial';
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

/** The material the translator draws for the sprite of `raw`. */
async function translatedMaterial(raw: Record<string, string> = {}): Promise<THREE.Material> {
  const r = await render(raw);
  return (await untilTranslated(findMesh(r.scene))).material as THREE.Material;
}

/** The albedo texture the translated material of the sprite of `raw` samples. */
async function albedoOf(raw: Record<string, string> = {}): Promise<THREE.Texture> {
  return sampledTexture(await translatedMaterial(raw), 'texture_albedo')!;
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
    const map = await albedoOf({ flip_h: 'true', hframes: '2' });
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

  it('double_sided=false culls the back face', async () => {
    expect(shaderTextOf(await translatedMaterial({ double_sided: 'false' }))).toContain('cull_back');
  });

  it('transparent=false → material.transparent === false', async () => {
    expect((await translatedMaterial({ transparent: 'false' })).transparent).toBe(false);
  });

  it('opaque sprite (transparent=false, alpha_cut DISABLED) writes depth', async () => {
    // An opaque quad must write depth to sort and occlude correctly against other opaque geometry,
    // which the disabled alpha-cut otherwise leaves false.
    expect((await translatedMaterial({ transparent: 'false' })).depthWrite).toBe(true);
  });

  it('default (transparent) sprite keeps depthWrite=false on the blended path', async () => {
    expect((await translatedMaterial({ modulate: 'Color(1, 1, 1, 0.5)' })).depthWrite).toBe(false);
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
  it('turns the loaded quad to the camera, keeping world up for FIXED_Y', async () => {
    const enabled = shaderTextOf(await translatedMaterial({ billboard: '1' }));
    const upright = shaderTextOf(await translatedMaterial({ billboard: '2' }));
    expect(enabled).toMatch(/MAIN_CAM_INV_VIEW_MATRIX\s*\[\s*1\s*\]/);
    expect(upright).toContain('MAIN_CAM_INV_VIEW_MATRIX');
    expect(upright).not.toMatch(/MAIN_CAM_INV_VIEW_MATRIX\s*\[\s*1\s*\]/);
  });

  it('uses projection and view depth to scale the loaded quad for fixed_size', async () => {
    const fixed = shaderTextOf(await translatedMaterial({ fixed_size: 'true' }));
    expect(fixed).toContain('PROJECTION_MATRIX');
    expect(fixed).toContain('MODELVIEW_MATRIX');
    expect(shaderTextOf(await translatedMaterial())).not.toContain('PROJECTION_MATRIX');
  });

  it('no_depth_test disables depth testing', async () => {
    // `set_flag(FLAG_DISABLE_DEPTH_TEST, p_no_depth)` (`material.cpp:3051`)
    // emits `render_mode depth_test_disabled` (`material.cpp:863-864`).
    expect(shaderTextOf(await translatedMaterial({ no_depth_test: 'true' }))).toContain(
      'depth_test_disabled'
    );
  });

  it('keeps depth testing on by default', async () => {
    expect(shaderTextOf(await translatedMaterial())).not.toContain('depth_test_disabled');
  });

  it('is unlit by default — FLAG_SHADED starts false', async () => {
    expect(shaderTextOf(await translatedMaterial())).toContain('unshaded');
  });

  it('shaded draws a lit material', async () => {
    // `set_shading_mode(p_shaded ? SHADING_MODE_PER_PIXEL : SHADING_MODE_UNSHADED)`
    // (`material.cpp:3045`).
    expect(shaderTextOf(await translatedMaterial({ shaded: 'true' }))).not.toContain('unshaded');
  });

  it("shaded uses the sprite material's own metallic and roughness", async () => {
    // `material_set_param(material, "metallic", 0.0)` / `"roughness", 1.0`
    // (`sprite_3d.cpp:721-722`).
    const material = await translatedMaterial({ shaded: 'true' });
    expect([uniformScalar(material, 'metallic'), uniformScalar(material, 'roughness')]).toEqual([0, 1]);
  });

  it('texture_filter NEAREST samples the composed texture unfiltered', async () => {
    // `set_texture_filter(p_filter)` (`material.cpp:3055`); row 0 of the sampler
    // table in `resources/textures/godotTextureFilter.ts`.
    const map = await albedoOf({ texture_filter: '0' });
    expect([map.magFilter, map.minFilter]).toEqual([THREE.NearestFilter, THREE.NearestFilter]);
    expect(map.anisotropy).toBe(1);
  });

  it('texture_filter LINEAR_..._ANISOTROPIC raises anisotropy', async () => {
    // Row 5: the anisotropy ceiling the sampler table pins.
    const map = await albedoOf({ texture_filter: '5' });
    expect([map.magFilter, map.minFilter]).toEqual([THREE.LinearFilter, THREE.LinearMipmapLinearFilter]);
    expect([map.generateMipmaps, map.anisotropy]).toEqual([true, godotTextureFilterState(5).anisotropy]);
  });
});
