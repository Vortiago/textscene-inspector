import { describe, expect, it, vi } from 'vitest';
import { visualLayersOf } from '../../../r3f/visualLayers';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { TscnExternalResource, TscnNode } from '../../../parser/types';
import type { Sprite3DProperties } from './types';
import { Vector3Axis } from '../../../godot/math/vector3Axis';
import { AlphaAntiAliasing } from '../../../godot/rendering/materials/alphaAntialiasing';
import { findMesh, instanceAs } from '../testing/reactThreeTestInstance';
import { sampledTexture, untilTranslated } from '../testing/translatedMaterial';
import { shaderTextOf, uniformScalar } from '../testing/surfaceUniforms';
import { quadUvWindow } from '../sprites/shared/testing/quadUvWindow';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import { HALF_FADE_ALPHA } from '../../../r3f/testing/halfFadeAlpha';
import { manualCameraAt, renderScene } from '../../../r3f/testing/renderScene';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';
import { recordGodotFormat } from '../../../resources/textures/sourceColorSpace';
import { AlphaCutMode } from '../../../godot/rendering/materials/alphaCut';
import { BillboardMode } from '../../../godot/rendering/materials/billboardMode';
import { TextureFilter } from '../../../godot/rendering/materials/textureFilter';
import { subResource } from '../../../testing/subResource';
import * as atlasBuild from '../../../resources/textures/atlastexture/build';
import { withGodotSurface } from '../../../r3f/spatialShader/godotSurfaceWrite';

const Sprite3D = registeredComponent('Sprite3D');

const TEXTURE_PATH = 'res://textures/sprite.png';

/** Build a THREE.Texture with explicit image dimensions for sizing/region tests. */
function makeTexture(imageWidth = 256, imageHeight = 256): THREE.Texture {
  const t = new THREE.Texture();
  // The test renderer needs only width and height to drive quad sizing. No GPU upload happens, so
  // `needsUpdate` stays false.
  (t as unknown as { image: { width: number; height: number } }).image = {
    width: imageWidth,
    height: imageHeight,
  };
  return t;
}

function makeNode(overrides: Partial<Sprite3DProperties> = {}): TscnNode {
  const props: Sprite3DProperties = {
    ...GEOMETRY_INSTANCE_DEFAULTS,
    name: overrides.name ?? 'Sprite',
    billboard: BillboardMode.BILLBOARD_DISABLED,
    shaded: false,
    no_depth_test: false,
    fixed_size: false,
    alpha_scissor_threshold: 0.5,
    alpha_hash_scale: 1.0,
    alpha_antialiasing_mode: AlphaAntiAliasing.ALPHA_ANTIALIASING_OFF,
    alpha_antialiasing_edge: 0.0,
    texture_filter: TextureFilter.LINEAR_WITH_MIPMAPS,
    alpha_cut: AlphaCutMode.DISABLED,
    axis: Vector3Axis.Z,
    pixel_size: 0.01,
    hframes: 1,
    vframes: 1,
    frame: 0,
    offset: { x: 0, y: 0 },
    region_enabled: false,
    modulate: { r: 1, g: 1, b: 1, a: 1 },
    render_priority: 0,
    centered: true,
    flip_h: false,
    flip_v: false,
    double_sided: true,
    transparent: true,
    ...overrides,
  };
  return {
    rawProperties: {},
    name: props.name ?? 'Sprite',
    type: 'Sprite3D',
    children: [],
    properties: props,
  };
}

function extRef(id: string, path: string): TscnExternalResource {
  return { id, type: 'Texture2D', path };
}

const VIEW = manualCameraAt({ x: 0, y: 0, z: 5 });

async function render(opts: {
  node: TscnNode;
  externals?: TscnExternalResource[];
  cached?: Array<{ path: string; texture: THREE.Texture | 'missing' }>;
}) {
  const fake = createFakeResourceLoader();
  for (const { path, texture } of opts.cached ?? []) {
    fake.textures.seed(path, texture === 'missing' ? null : texture);
  }
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider externalResources={opts.externals ?? []}>
        <Sprite3D node={opts.node} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await renderScene(renderer, VIEW);
  return renderer;
}

/** The material the translator draws for the sprite, with the fade the cull sets on it. */
async function translatedMaterialOf(opts: Parameters<typeof render>[0]): Promise<THREE.Material> {
  const renderer = await render(opts);
  const { material } = await untilTranslated(findMesh(renderer.scene));
  await renderScene(renderer, VIEW);
  return material as THREE.Material;
}

/** The albedo texture the translated material of the sprite samples. */
async function sampledAlbedoOf(opts: Parameters<typeof render>[0]): Promise<THREE.Texture | undefined> {
  return sampledTexture(await translatedMaterialOf(opts), 'texture_albedo');
}

describe('Sprite3D sampling a placeholder', () => {
  const source = 'SubResource("source")';
  const region = { region_enabled: true, region_rect: { x: 32, y: 16, width: 64, height: 32 } };

  function scene(width: number, props: Partial<Sprite3DProperties>, atlas?: Record<string, string>) {
    const resources = [
      subResource('NoiseTexture2D', 'source', { width: String(width), height: String(width / 2) }),
    ];
    if (props.materialOverride) {
      resources.push(
        subResource('Shader', 'uv', {
          code: '"shader_type spatial; render_mode unshaded; void fragment(){ ALBEDO = vec3(UV, 0.5); }"',
        }),
        subResource('ShaderMaterial', 'material', { shader: 'SubResource("uv")' })
      );
    }
    if (atlas) resources.push(subResource('AtlasTexture', 'cell', { atlas: source, ...atlas }));
    return (
      <SceneResourcesProvider internalResources={resources} externalResources={[]}>
        <Sprite3D node={makeNode({ texture: atlas ? 'SubResource("cell")' : source, ...props })} />
      </SceneResourcesProvider>
    );
  }

  it.each([false, true])(
    'prepares the edited shader attributes before upload (atlas %s)',
    async (onAtlas) => {
      const atlas = onAtlas ? {} : undefined;
      const draw = (props: Partial<Sprite3DProperties>) =>
        scene(128, { materialOverride: 'SubResource("material")', ...props }, atlas);
      const renderer = await ReactThreeTestRenderer.create(draw({}));
      const mesh = await untilTranslated(findMesh(renderer.scene));
      function check(uv: number[], color = [255, 255, 255, 255]) {
        const { geometry } = mesh;
        const uploaded = ['uv_attrib', 'color_attrib', 'axis_tangent_attrib'].map((name) =>
          geometry.getAttribute(name)
        );
        expect(withGodotSurface(geometry)).toBe(false);
        expect(geometry.getAttribute('uv_attrib')).toBe(uploaded[0]);
        expect(geometry.getAttribute('color_attrib')).toBe(uploaded[1]);
        expect(geometry.getAttribute('axis_tangent_attrib')).toBe(uploaded[2]);
        expect(Array.from(uploaded[0]!.array)).toEqual(uv);
        expect(Array.from(uploaded[1]!.array.slice(0, 4))).toEqual(color);
      }
      const full = [0, 0, 1, 0, 0, 1, 1, 1];
      check(full);
      await renderer.update(draw(region));
      expect(findMesh(renderer.scene)).toBe(mesh);
      check([0.25, 0.25, 0.75, 0.25, 0.25, 0.75, 0.75, 0.75]);
      const retained = mesh.geometry;
      const modulate = { r: 0.5, g: 1, b: 0, a: 1 };
      await renderer.update(draw({ ...region, flip_h: true, modulate }));
      expect(mesh.geometry).toBe(retained);
      check([0.75, 0.25, 0.25, 0.25, 0.75, 0.75, 0.25, 0.75], [127, 255, 0, 255]);
      await renderer.update(draw({}));
      check(full);
      await renderer.unmount();
    }
  );

  it.each([false, true])('normalizes regions after a size-only edit (atlas %s)', async (onAtlas) => {
    const atlas = onAtlas ? {} : undefined;
    const renderer = await ReactThreeTestRenderer.create(scene(128, region, atlas));
    const quad = () => findMesh(renderer.scene).geometry;
    expect(Array.from(quad().getAttribute('uv').array)).toEqual([
      0.25, 0.75, 0.75, 0.75, 0.25, 0.25, 0.75, 0.25,
    ]);
    const albedo = async () =>
      sampledTexture(
        (await untilTranslated(findMesh(renderer.scene))).material as THREE.Material,
        'texture_albedo'
      )!;
    expect((await albedo()).image).toMatchObject({ width: 4, height: 4 });
    expect((await albedo()).wrapS).toBe(THREE.ClampToEdgeWrapping);
    await renderer.update(scene(96, region, atlas));
    expect(quadUvWindow(quad())).toEqual({
      offset: { x: expect.closeTo(1 / 3), y: 0 },
      repeat: { x: expect.closeTo(2 / 3), y: expect.closeTo(2 / 3) },
    });
    await renderer.update(scene(64, region, atlas));
    expect(quadUvWindow(quad()).repeat.x).toBe(onAtlas ? 0.5 : 1);
    expect((await albedo()).wrapS).toBe(onAtlas ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping);
    await renderer.unmount();
  });

  it('uses a CanvasTexture’s reported cell size without reapplying the inner atlas origin', async () => {
    const resources = [
      subResource('NoiseTexture2D', 'source', { width: '128', height: '64' }),
      subResource('AtlasTexture', 'cell', { atlas: source, region: 'Rect2(2, 1, 8, 4)' }),
      subResource('CanvasTexture', 'canvas', { diffuse_texture: 'SubResource("cell")' }),
    ];
    const node = makeNode({
      texture: 'SubResource("canvas")',
      region_enabled: true,
      region_rect: { x: 2, y: 1, width: 4, height: 2 },
    });
    const renderer = await ReactThreeTestRenderer.create(
      <SceneResourcesProvider internalResources={resources} externalResources={[]}>
        <Sprite3D node={node} />
      </SceneResourcesProvider>
    );
    expect(quadUvWindow(findMesh(renderer.scene).geometry)).toEqual({
      offset: { x: 0.25, y: 0.25 },
      repeat: { x: 0.5, y: 0.5 },
    });
    await renderer.unmount();
  });

  it('divides and flips the region in declared pixels', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      scene(128, { ...region, hframes: 2, vframes: 2, frame: 1, flip_h: true, flip_v: true })
    );
    expect(quadUvWindow(findMesh(renderer.scene).geometry)).toEqual({
      offset: { x: 0.75, y: 0.75 },
      repeat: { x: -0.25, y: -0.25 },
    });
    await renderer.unmount();
  });

  it('samples the sheet without rasterizing a crop even for a large atlas region', async () => {
    const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture').mockReturnValue(null);
    try {
      const renderer = await ReactThreeTestRenderer.create(
        scene(4096, {}, { region: 'Rect2(0, 0, 4096, 2048)' })
      );
      expect(crop).not.toHaveBeenCalled();
      expect(quadUvWindow(findMesh(renderer.scene).geometry)).toEqual({
        offset: { x: 0, y: 0 },
        repeat: { x: 1, y: 1 },
      });
      await renderer.unmount();
    } finally {
      crop.mockRestore();
    }
  });
});

describe('<Sprite3D> (WI-R3F-13)', () => {
  it('renders a textured mesh when the texture loads', async () => {
    const sampled = await sampledAlbedoOf({
      node: makeNode({ texture: 'ExtResource("1_tex")' }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(64, 64) }],
    });
    expect(sampled).toBeInstanceOf(THREE.Texture);
  });

  it('decodes an image file as sRGB, as its material samples `texture_albedo` (sprite_3d.cpp:306)', async () => {
    const sampled = await sampledAlbedoOf({
      node: makeNode({ texture: 'ExtResource("1_tex")' }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(sampled?.colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it('reads a Lum8 texture raw, as a format with no sRGB view (material_storage.cpp:1073)', async () => {
    const sampled = await sampledAlbedoOf({
      node: makeNode({ texture: 'ExtResource("1_tex")' }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: recordGodotFormat(makeTexture(8, 8), 'Lum8') }],
    });
    expect(sampled?.colorSpace).toBe(THREE.NoColorSpace);
  });

  it('renders a magenta placeholder when the texture is missing', async () => {
    const renderer = await render({
      node: makeNode({ name: 'Missing', texture: 'ExtResource("1_tex")' }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: 'missing' }],
    });
    const group = renderer.scene.findByProps({ name: 'Missing' });
    // Placeholder uses a magenta meshBasicMaterial; search for it.
    const meshes = renderer.scene.findAllByType('Mesh');
    const placeholder = meshes.find((m) => {
      const mat = instanceAs<THREE.Mesh>(m).material as THREE.MeshBasicMaterial;
      return mat.color.r === 1 && mat.color.g === 0 && mat.color.b === 1;
    });
    expect(group).toBeDefined();
    expect(placeholder).toBeDefined();
  });

  it('draws nothing when no texture is authored (sprite_3d.cpp:798)', async () => {
    const renderer = await render({ node: makeNode({ name: 'Unset' }) });
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('lays the quad on the plane its axis faces', async () => {
    const tex = makeTexture(32, 32);
    const renderer = await render({
      node: makeNode({ texture: 'ExtResource("1_tex")', axis: Vector3Axis.Y }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: tex }],
    });
    const geometry = findMesh(renderer.scene).geometry;
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new THREE.Vector3());
    expect(size.toArray().map((v) => Math.round(v * 1e5) / 1e5)).toEqual([0.32, 0, 0.32]);
  });

  it('scales the quad by pixel_size × image dimensions', async () => {
    const tex = makeTexture(200, 100);
    const renderer = await render({
      node: makeNode({ texture: 'ExtResource("1_tex")', pixel_size: 0.01 }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: tex }],
    });
    const geom = findMesh(renderer.scene).geometry as unknown as {
      parameters: { width: number; height: number };
    };
    // 200 px × 0.01 = 2 world units wide; 100 px × 0.01 = 1 world unit tall.
    expect(geom.parameters.width).toBeCloseTo(2, 5);
    expect(geom.parameters.height).toBeCloseTo(1, 5);
  });

  it('hands modulate to the quad as its vertex colour, cut to eight bits', async () => {
    const renderer = await render({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        modulate: { r: 1, g: 0.5, b: 0, a: 0.8 },
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    const colours = findMesh(renderer.scene).geometry.getAttribute('color');
    expect(Array.from(colours.array.slice(0, 4))).toEqual([255, 127, 0, 204]);
  });

  it('fades the material by transparency', async () => {
    const material = await translatedMaterialOf({
      node: makeNode({ texture: 'ExtResource("1_tex")', transparency: 0.5 }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(material).toMatchObject({ opacity: HALF_FADE_ALPHA, transparent: true });
  });

  it('blends an opaque sprite at the fade alpha alone when transparency is set', async () => {
    const material = await translatedMaterialOf({
      node: makeNode({ texture: 'ExtResource("1_tex")', transparent: false, transparency: 0.5 }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(material).toMatchObject({ transparent: true, depthWrite: false, opacity: HALF_FADE_ALPHA });
  });

  it('drops the texture alpha of an opaque sprite when transparency is set', async () => {
    const material = await translatedMaterialOf({
      node: makeNode({ texture: 'ExtResource("1_tex")', transparent: false, transparency: 0.5 }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    // TRANSPARENCY_DISABLED writes no ALPHA, so the texture alpha never reaches the blend.
    expect(shaderTextOf(material)).not.toContain('ALPHA *=');
  });

  // The fade's alpha pass blends with the material's mix (`scene_shader_forward_clustered.cpp:437`).
  it('blends a discard-cut sprite when transparency is set', async () => {
    const material = await translatedMaterialOf({
      node: makeNode({ texture: 'ExtResource("1_tex")', alpha_cut: AlphaCutMode.DISCARD, transparency: 0.5 }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(material).toMatchObject({ transparent: true, depthWrite: false, blending: THREE.NormalBlending });
  });

  it('applies region_rect as a texture sub-rectangle when region_enabled', async () => {
    const tex = makeTexture(100, 100);
    const renderer = await render({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        region_enabled: true,
        region_rect: { x: 25, y: 25, width: 50, height: 50 },
        pixel_size: 0.01,
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: tex }],
    });
    const mesh = findMesh(renderer.scene);
    const uv = quadUvWindow(mesh.geometry);
    expect(uv.repeat.x).toBeCloseTo(0.5, 5);
    expect(uv.repeat.y).toBeCloseTo(0.5, 5);
    // Y-flip: offset.y = 1 - (25 + 50) / 100 = 0.25
    expect(uv.offset.x).toBeCloseTo(0.25, 5);
    expect(uv.offset.y).toBeCloseTo(0.25, 5);
    const geom = mesh.geometry as unknown as { parameters: { width: number; height: number } };
    expect(geom.parameters.width).toBeCloseTo(0.5, 5);
    expect(geom.parameters.height).toBeCloseTo(0.5, 5);
  });

  it('applies spritesheet UV: frame=0, hframes=4, vframes=2 → top-left tile', async () => {
    const tex = makeTexture(400, 200);
    const renderer = await render({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        hframes: 4,
        vframes: 2,
        frame: 0,
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: tex }],
    });
    const uv = quadUvWindow(findMesh(renderer.scene).geometry);
    // repeat = (1/4, 1/2); offset for top-left = (0, 1 - 1/2) = (0, 0.5)
    expect(uv.repeat.x).toBeCloseTo(0.25, 5);
    expect(uv.repeat.y).toBeCloseTo(0.5, 5);
    expect(uv.offset.x).toBeCloseTo(0, 5);
    expect(uv.offset.y).toBeCloseTo(0.5, 5);
  });

  it('applies spritesheet UV: frame=5, hframes=4, vframes=2 → second row, second column', async () => {
    const tex = makeTexture(400, 200);
    const renderer = await render({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        hframes: 4,
        vframes: 2,
        frame: 5,
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: tex }],
    });
    const uv = quadUvWindow(findMesh(renderer.scene).geometry);
    // frame=5 → col = 5%4 = 1, row = floor(5/4) = 1
    // offset = (1/4, 1 - (1+1)/2) = (0.25, 0)
    expect(uv.offset.x).toBeCloseTo(0.25, 5);
    expect(uv.offset.y).toBeCloseTo(0, 5);
  });

  it('frame_coords overrides the linear frame index', async () => {
    const tex = makeTexture(300, 100);
    const renderer = await render({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        hframes: 3,
        vframes: 1,
        frame: 0,
        frame_coords: { x: 2, y: 0 },
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: tex }],
    });
    const uv = quadUvWindow(findMesh(renderer.scene).geometry);
    // col=2, row=0 → offset = (2/3, 1 - 1/1) = (0.6667, 0)
    expect(uv.offset.x).toBeCloseTo(2 / 3, 5);
    expect(uv.offset.y).toBeCloseTo(0, 5);
  });

  it('alpha_cut=DISCARD scissors the fragments and writes depth', async () => {
    const material = await translatedMaterialOf({
      node: makeNode({ texture: 'ExtResource("1_tex")', alpha_cut: AlphaCutMode.DISCARD }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(shaderTextOf(material)).toContain('ALPHA_SCISSOR_THRESHOLD');
    expect(material.depthWrite).toBe(true);
  });

  it('alpha_cut=DISCARD cuts at the authored alpha_scissor_threshold', async () => {
    // `sprite_3d.cpp:281` feeds the node's own `alpha_scissor_threshold` to the
    // material; the scissor compares against it (`scene_forward_clustered.glsl:1391`).
    const material = await translatedMaterialOf({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        alpha_cut: AlphaCutMode.DISCARD,
        alpha_scissor_threshold: 0.25,
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(uniformScalar(material, 'alpha_scissor_threshold')).toBe(0.25);
  });

  it('alpha_cut=DISABLED blends at full modulate alpha', async () => {
    // `sprite_3d.cpp:293` → TRANSPARENCY_ALPHA, which writes ALPHA in the generated shader
    // (`material.cpp:1836`) and so raises `uses_alpha` (`scene_shader_forward_clustered.cpp:123`).
    // That flag alone picks the alpha list (`scene_shader_forward_clustered.h:279-287`,
    // `render_forward_clustered.cpp:4079-4090`), and no colour is read.
    const material = await translatedMaterialOf({
      node: makeNode({ texture: 'ExtResource("1_tex")' }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(material.opacity).toBe(1);
    expect(material.transparent).toBe(true);
    // `depth_draw_opaque` on a blended surface writes no depth (`material.cpp:800`).
    expect(material.depthWrite).toBe(false);
  });

  it('alpha_cut=DISCARD paints opaque', async () => {
    // `sprite_3d.cpp:287` → TRANSPARENCY_ALPHA_SCISSOR, whose fragment tail
    // forces `alpha = 1.0` (`scene_forward_clustered.glsl:1413-1415`), so the
    // surface lands in the opaque list rather than the blended one.
    const material = await translatedMaterialOf({
      node: makeNode({ texture: 'ExtResource("1_tex")', alpha_cut: AlphaCutMode.DISCARD }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(material.transparent).toBe(false);
  });

  it('alpha_cut=OPAQUE_PREPASS blends uncut and leaves its depth to the depth prepass', async () => {
    // `sprite_3d.cpp:289` → TRANSPARENCY_ALPHA_DEPTH_PRE_PASS: the colour pass blends, and the
    // depth prepass cuts at the scene's `opaque_prepass_threshold`
    // (`render_forward_clustered.cpp:1791`), never the node's own `alpha_scissor_threshold`.
    const material = await translatedMaterialOf({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        alpha_cut: AlphaCutMode.OPAQUE_PREPASS,
        alpha_scissor_threshold: 0.25,
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(material).toMatchObject({ transparent: true, depthWrite: false });
    expect(shaderTextOf(material)).toContain('depth_prepass_alpha');
    expect(shaderTextOf(material)).not.toContain('ALPHA_SCISSOR_THRESHOLD');
  });

  it('alpha_cut=HASH hashes rather than blends', async () => {
    // `sprite_3d.cpp:291-292` → TRANSPARENCY_ALPHA_HASH, whose fragment tail forces `alpha = 1.0`
    // (`scene_forward_clustered.glsl:1413-1415`): a dithered discard into the opaque pass, never a
    // blend.
    const material = await translatedMaterialOf({
      node: makeNode({ texture: 'ExtResource("1_tex")', alpha_cut: AlphaCutMode.HASH }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(shaderTextOf(material)).toContain('ALPHA_HASH_SCALE');
    expect(material).toMatchObject({ depthWrite: true, transparent: false });
  });

  it('hashes at the authored alpha_hash_scale', async () => {
    const material = await translatedMaterialOf({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        alpha_cut: AlphaCutMode.HASH,
        alpha_hash_scale: 0.3,
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(uniformScalar(material, 'alpha_hash_scale')).toBeCloseTo(0.3, 6);
  });

  it('transparent=false disables hashing, as it disables the whole alpha-cut switch', async () => {
    // `sprite_3d.cpp:286` gates every `mat_transparency` arm on FLAG_TRANSPARENT.
    const material = await translatedMaterialOf({
      node: makeNode({ texture: 'ExtResource("1_tex")', alpha_cut: AlphaCutMode.HASH, transparent: false }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(shaderTextOf(material)).not.toContain('ALPHA_HASH_SCALE');
  });

  it('alpha_antialiasing_mode turns alpha to coverage on for a DISCARD sprite', async () => {
    // `get_material_for_2d` hands the mode on (`sprite_3d.cpp:299`), and the cut blends its ramp.
    const material = await translatedMaterialOf({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        alpha_cut: AlphaCutMode.DISCARD,
        alpha_antialiasing_mode: AlphaAntiAliasing.ALPHA_ANTIALIASING_ALPHA_TO_COVERAGE,
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(material).toMatchObject({ alphaToCoverage: true, transparent: true, depthWrite: false });
  });

  it('ramps the edge of an antialiased DISCARD sprite past its threshold', async () => {
    // `sprite_3d.cpp:281-283` hands the threshold and the edge to the material.
    const material = await translatedMaterialOf({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        alpha_cut: AlphaCutMode.DISCARD,
        alpha_scissor_threshold: 0.4,
        alpha_antialiasing_mode: AlphaAntiAliasing.ALPHA_ANTIALIASING_ALPHA_TO_COVERAGE_AND_TO_ONE,
        alpha_antialiasing_edge: 0.2,
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect([
      uniformScalar(material, 'alpha_scissor_threshold'),
      uniformScalar(material, 'alpha_antialiasing_edge'),
    ]).toEqual([expect.closeTo(0.4, 6), expect.closeTo(0.2, 6)]);
  });

  it('leaves an antialiased sprite with no cut as it is (edge case)', async () => {
    const material = await translatedMaterialOf({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        alpha_antialiasing_mode: AlphaAntiAliasing.ALPHA_ANTIALIASING_ALPHA_TO_COVERAGE,
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(8, 8) }],
    });
    expect(material.alphaToCoverage).toBe(false);
  });

  it('clamps the sampler for a frame window inside [0, 1]', async () => {
    // `sprite_3d.cpp:163` derives `texture_repeat` from the frame's UV corners,
    // so the ordinary sprite is CLAMP and repeating it would smear a half-texel
    // of the opposite edge across all four borders under linear filtering.
    const sampled = await sampledAlbedoOf({
      node: makeNode({ texture: 'ExtResource("1_tex")' }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(64, 64) }],
    });
    expect([sampled?.wrapS, sampled?.wrapT]).toEqual([THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping]);
  });

  it('repeats the sampler only where the frame window overruns the texture', async () => {
    const sampled = await sampledAlbedoOf({
      node: makeNode({
        texture: 'ExtResource("1_tex")',
        region_enabled: true,
        region_rect: { x: 0, y: 0, width: 192, height: 128 },
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(64, 64) }],
    });
    expect([sampled?.wrapS, sampled?.wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping]);
  });

  it('render_priority maps to mesh.renderOrder + transform origin propagates to mesh.position', async () => {
    const tex = makeTexture(8, 8);
    const renderer = await render({
      node: makeNode({
        name: 'Positioned',
        texture: 'ExtResource("1_tex")',
        render_priority: 7,
        transform: {
          basis_x: { x: 1, y: 0, z: 0 },
          basis_y: { x: 0, y: 1, z: 0 },
          basis_z: { x: 0, y: 0, z: 1 },
          origin: { x: 3, y: 0, z: -1 },
        },
      }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: tex }],
    });
    const mesh = renderer.scene.findByProps({ name: 'Positioned' });
    expect(mesh.instance.renderOrder).toBe(7);
    expect(mesh.instance.position.x).toBe(3);
    expect(mesh.instance.position.z).toBe(-1);
  });

  // The sprite samples a clone that carries its own sampler state. The source is the loader's
  // cached entry, shared with every other node that samples the file, so disposing it would
  // blank them all.
  describe('texture ownership on unmount', () => {
    it('disposes the clone it made, and leaves the shared source alone', async () => {
      const tex = makeTexture(64, 64);
      const sourceDispose = vi.spyOn(tex, 'dispose');
      const renderer = await render({
        node: makeNode({ texture: 'ExtResource("1_tex")', hframes: 2, vframes: 2, frame: 1 }),
        externals: [extRef('1_tex', TEXTURE_PATH)],
        cached: [{ path: TEXTURE_PATH, texture: tex }],
      });
      const { material } = await untilTranslated(findMesh(renderer.scene));
      const clone = sampledTexture(material as THREE.Material, 'texture_albedo')!;
      expect(clone).not.toBe(tex);
      const cloneDispose = vi.spyOn(clone, 'dispose');

      await renderer.unmount();

      expect(cloneDispose).toHaveBeenCalled();
      expect(sourceDispose).not.toHaveBeenCalled();
    });

    it('never disposes the shared source, region or no region', async () => {
      const tex = makeTexture(64, 64);
      const sourceDispose = vi.spyOn(tex, 'dispose');
      const renderer = await render({
        node: makeNode({ texture: 'ExtResource("1_tex")' }),
        externals: [extRef('1_tex', TEXTURE_PATH)],
        cached: [{ path: TEXTURE_PATH, texture: tex }],
      });

      await renderer.unmount();

      expect(sourceDispose).not.toHaveBeenCalled();
    });
  });
});

describe('<Sprite3D> render layers', () => {
  it("carries the node's layers on its quad, which a ReflectionProbe's masks test", async () => {
    const renderer = await render({
      node: makeNode({ texture: 'ExtResource("1_tex")', layers: 2 }),
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture(64, 64) }],
    });
    expect(visualLayersOf(findMesh(renderer.scene))).toBe(2);
  });
});
