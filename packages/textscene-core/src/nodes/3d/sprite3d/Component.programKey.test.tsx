import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { TscnNode } from '../../../parser/types';
import { type Sprite3DProperties } from './types';
import { Vector3Axis } from '../../../godot/math/vector3Axis';
import { AlphaAntiAliasing } from '../../../godot/rendering/materials/alphaAntialiasing';
import { findMesh } from '../testing/reactThreeTestInstance';
import { untilTranslated } from '../testing/translatedMaterial';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';
import { AlphaCutMode } from '../../../godot/rendering/materials/alphaCut';
import { BillboardMode } from '../../../godot/rendering/materials/billboardMode';
import { TextureFilter } from '../../../godot/rendering/materials/textureFilter';

const Sprite3D = registeredComponent('Sprite3D');

const TEXTURE_PATH = 'res://textures/sprite.png';

function makeNode(overrides: Partial<Sprite3DProperties>): TscnNode {
  const props: Sprite3DProperties = {
    ...GEOMETRY_INSTANCE_DEFAULTS,
    name: 'Sprite',
    texture: 'ExtResource("1_tex")',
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
    axis: Vector3Axis.Y,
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
    // Single-sided: Godot's `double_sided` default renders a transparent sprite twice
    // (r187 `WebGLRenderer.js:2178-2188`), and that per-pass `needsUpdate` would hide the staleness
    // these cases pin.
    double_sided: false,
    transparent: true,
    ...overrides,
  };
  return { rawProperties: {}, name: 'Sprite', type: 'Sprite3D', children: [], properties: props };
}

const programKeyOf = (mesh: THREE.Mesh) => (mesh.material as THREE.Material).customProgramCacheKey();

/** Whether the edit moves the program key of the translated material, which three compiles a program for. */
async function movesProgramKey(
  before: Partial<Sprite3DProperties>,
  after: Partial<Sprite3DProperties>
): Promise<boolean> {
  const fake = createFakeResourceLoader();
  const texture = new THREE.Texture();
  (texture as unknown as { image: { width: number; height: number } }).image = {
    width: 64,
    height: 64,
  };
  fake.textures.seed(TEXTURE_PATH, texture);
  const tree = (props: Partial<Sprite3DProperties>) => (
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider externalResources={[{ id: '1_tex', type: 'Texture2D', path: TEXTURE_PATH }]}>
        <Sprite3D node={makeNode(props)} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(tree(before));
  const mesh = findMesh(renderer.scene);
  const keyBefore = programKeyOf(await untilTranslated(mesh));
  await renderer.update(tree(after));
  await settleLoads();
  return programKeyOf(await untilTranslated(mesh)) !== keyBefore;
}

/** The default sprite is already blended; only the alpha-cut arms leave that pass. */
const OPAQUE_CUT: Partial<Sprite3DProperties> = { alpha_cut: AlphaCutMode.DISCARD };

describe('<Sprite3D> moves the program key when a baked program parameter moves', () => {
  it('transparent true → false forces the sprite into the opaque pass', async () => {
    expect(await movesProgramKey({}, { transparent: false })).toBe(true);
  });

  it('double_sided false → true draws the back face', async () => {
    expect(await movesProgramKey({}, { double_sided: true })).toBe(true);
  });

  it('alpha_cut DISCARD → HASH, the one parameter that moves', async () => {
    expect(await movesProgramKey(OPAQUE_CUT, { alpha_cut: AlphaCutMode.HASH })).toBe(true);
  });

  it('alpha_cut DISABLED → DISCARD leaves the blended pass', async () => {
    // `scene_shader_forward_clustered.cpp:252` puts a scissored surface in the opaque list.
    expect(await movesProgramKey({}, OPAQUE_CUT)).toBe(true);
  });
});

describe('<Sprite3D> keeps the program key for a plain uniform', () => {
  it('transparency 0 → 0.5 is opacity alone', async () => {
    expect(await movesProgramKey({}, { transparency: 0.5 })).toBe(false);
  });

  it('modulate RGB is the colour uniform', async () => {
    expect(await movesProgramKey({}, { modulate: { r: 1, g: 0, b: 0, a: 1 } })).toBe(false);
  });

  it('alpha_scissor_threshold 0 → 0.5 is a uniform value', async () => {
    expect(await movesProgramKey({ ...OPAQUE_CUT, alpha_scissor_threshold: 0 }, OPAQUE_CUT)).toBe(false);
  });
});
