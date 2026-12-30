import { act } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sprite2D } from '../../nodes/2d/sprite2d/Component';
import { parseSprite2D } from '../../nodes/2d/sprite2d/parser';
import { sceneTables } from '../../resources/reading/reading.testkit';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { topDownTexture } from '../../resources/textures/topDownTexture';
import { tileTextureAt } from '../../resources/tileset/testing/tileTexture';
import { defaultTileData, type TileAnimation } from '../../resources/tileset/types';
import { CanvasTextureBinding } from '../../shaders/canvas/canvasTexture';
import { SceneStack } from '../testing/SceneStack';
import { fakeTiledUploads } from '../tiledUpload/fakeTiledUploads.testkit';
import { DEFAULT_SHADER } from './defaultShaders';
import { loadCanvasShaderDraw } from './loadCanvasShaderDraw';
import { tilePlayback } from './tilePlayback.testkit';
import { TileShaderRun } from './TileShaderRun';

vi.mock('../canvasRenderer/canvasNodesHandler', () => ({ useNodesHandler: () => 'ready' }));
const shaderOptions = vi.hoisted(() => ({}));
vi.mock('../projectShaderOptions', () => ({ useProjectShaderOptions: () => shaderOptions }));

const LARGE = 32;
const propertiesAt = (x: number) =>
  parseSprite2D(
    { type: 'node', attributes: { type: 'Sprite2D', name: 'S' } },
    { texture: 'SubResource("canvas")', offset: `Vector2(${x}, 0)` }
  );

interface CanvasMapSettings {
  readonly normal?: string;
  readonly specular?: string;
  readonly shininess?: number;
}

/** A CanvasTexture on one sheet, with these settings of its maps. */
const canvasOf = ({ normal, specular, shininess = 1 }: CanvasMapSettings) =>
  sceneTables(`
[ext_resource type="Texture2D" path="res://sheet.png" id="sheet"]
[ext_resource type="Texture2D" path="res://a.png" id="a"]
[ext_resource type="Texture2D" path="res://b.png" id="b"]
[ext_resource type="Texture2D" path="res://c.png" id="c"]

[sub_resource type="CanvasTexture" id="canvas"]
diffuse_texture = ExtResource("sheet")
${normal ? `normal_texture = ExtResource("${normal}")` : ''}
${specular ? `specular_texture = ExtResource("${specular}")` : ''}
specular_shininess = ${shininess}
`);

function image(width: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(width * 4 * 4), width, 4);
  texture.flipY = true;
  return texture;
}

/** A sprite whose sheet and `a.png` have loaded, over an upload queue that tiles a large map alone. */
async function mountSprite(first: CanvasMapSettings) {
  await loadCanvasShaderDraw();
  const { loader, textures } = createFakeResourceLoader();
  textures.seed('res://sheet.png', image(8));
  textures.seed('res://a.png', image(16));
  const { wrapper: Uploads, queue, pending } = fakeTiledUploads();
  queue.needsTiling = (texture) => (texture.image as { width: number }).width === LARGE;
  const bind = vi.spyOn(CanvasTextureBinding.prototype, 'bind');
  const view = (settings: CanvasMapSettings, x = 0) => (
    <SceneStack scene={canvasOf(settings)} loader={loader} workspace="2d">
      <Uploads>
        <Sprite2D
          node={{ rawProperties: {}, name: 'S', type: 'Sprite2D', children: [], properties: propertiesAt(x) }}
        />
      </Uploads>
    </SceneStack>
  );
  const renderer = await ReactThreeTestRenderer.create(view(first));
  return {
    pending,
    bind,
    /** The left edge of the drawn rect. */
    left: () => {
      const { geometry } = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
      return geometry.boundingBox!.min.x;
    },
    meshes: () => renderer.scene.findAllByType('Mesh').length,
    edit: (settings: CanvasMapSettings, x?: number) => renderer.update(view(settings, x)),
    load: (path: string, texture: THREE.Texture) => act(async () => textures._resolve(path, texture)),
    fail: (path: string) => act(async () => textures._fail(path, 'no file')),
    unmount: () => renderer.unmount(),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('an edit that names another map', () => {
  it.each([
    ['replaces the normal map', 'normal', 'a'],
    ['adds the first normal map', 'normal', undefined],
    ['replaces the specular map', 'specular', 'a'],
  ] as const)('keeps the last draw while the map loads and uploads when it %s', async (_, slot, first) => {
    const { bind, meshes, edit, load, pending, unmount } = await mountSprite({ [slot]: first });
    expect(meshes()).toBe(1);
    const boundMaps = () => bind.mock.lastCall![2]!;
    const lastMaps = boundMaps();

    await edit({ [slot]: 'b' });
    expect(meshes()).toBe(1);
    expect(boundMaps()).toBe(lastMaps);
    const map = image(LARGE);
    await load('res://b.png', map);

    expect(meshes()).toBe(1);
    expect(boundMaps()).toBe(lastMaps);
    await act(async () => pending.at(-1)!.finish(true));
    expect(meshes()).toBe(1);
    expect(boundMaps()[slot]).toBe(topDownTexture(map));
    await unmount();
  });

  it('moves with an edit of the item while the map uploads', async () => {
    const { left, edit, load, unmount } = await mountSprite({ normal: 'a' });
    const start = left();
    await edit({ normal: 'b' });
    await load('res://b.png', image(LARGE));

    await edit({ normal: 'b' }, 5);

    expect(left()).toBe(start + 5);
    await unmount();
  });

  it('keeps a replaced map while the other map still loads for the first time', async () => {
    const { bind, meshes, edit, unmount } = await mountSprite({ normal: 'a', specular: 'c' });
    const { normal } = bind.mock.lastCall![2]!;
    expect(normal).not.toBeNull();

    await edit({ normal: 'b', specular: 'c' });

    expect(meshes()).toBe(1);
    expect(bind.mock.lastCall![2]!.normal).toBe(normal);
    await unmount();
  });

  it('draws with no map once the file fails to load', async () => {
    const { bind, meshes, edit, fail, unmount } = await mountSprite({ normal: 'a' });

    await edit({ normal: 'b' });
    await fail('res://b.png');

    expect(meshes()).toBe(1);
    expect(bind.mock.lastCall![2]!.normal).toBeNull();
    await unmount();
  });
});

describe('an edit while the first map of an item still loads', () => {
  it.each(['normal', 'specular'])('shows the new shininess at once when it is the %s map', async (slot) => {
    const { bind, meshes, edit, unmount } = await mountSprite({ [slot]: 'b' });

    await edit({ [slot]: 'b', shininess: 0.25 });

    expect(meshes()).toBe(1);
    expect(bind.mock.lastCall![2]!.specularShininess.a).toBe(0.25);
    await unmount();
  });
});

const ORIGIN = { x: 0, y: 0 };
const SAMPLER = { filter: 0, repeat: 0 };
const TILE_SIZE = { x: 4, y: 4 };
const TILE_DATA = defaultTileData();

/** A padded tile whose CanvasTexture names `normal`, one of two gradients, as its normal map. */
function paddedTile(normal: 'a' | 'b', animation: TileAnimation | null) {
  const gradientTexture = (id: string) =>
    `[sub_resource type="GradientTexture2D" id="${id}"]\ngradient = SubResource("gradient")\nwidth = 8\nheight = 4\n`;
  const { internalResources } = sceneTables(`
[sub_resource type="Gradient" id="gradient"]

${['sheet', 'a', 'b'].map(gradientTexture).join('\n')}
[sub_resource type="CanvasTexture" id="canvas"]
diffuse_texture = SubResource("sheet")
normal_texture = SubResource("${normal}")
`);
  const tile = { sizeInAtlas: { x: 1, y: 1 }, animation, alternatives: new Map([[0, TILE_DATA]]) };
  const source = {
    texture: tileTextureAt('SubResource("canvas")', internalResources),
    margins: ORIGIN,
    separation: ORIGIN,
    textureRegionSize: TILE_SIZE,
    usesTexturePadding: true,
    tiles: new Map([['0:0', tile]]),
  };
  const cell = {
    coords: ORIGIN,
    atlasCoords: ORIGIN,
    alternativeId: 0,
    sourceId: 0,
    source,
    tile,
    tileData: TILE_DATA,
  };
  return (
    <TileShaderRun
      shader={DEFAULT_SHADER}
      source={source}
      cells={[cell]}
      tileSet={{ shape: 0, layout: 0, offsetAxis: 0, tileSize: TILE_SIZE, usesUvClipping: false }}
      finalModulate={{ r: 1, g: 1, b: 1, a: 1 }}
      sampler={SAMPLER}
      renderOrder={0}
      itemOrigin={ORIGIN}
    />
  );
}

async function mountPaddedTile(animation: TileAnimation | null) {
  await loadCanvasShaderDraw();
  const { wrapper: Uploads, pending } = fakeTiledUploads();
  const finishAll = () => act(async () => pending.forEach((upload) => upload.finish(true)));
  const { Playback, writeAt } = tilePlayback();
  const view = (normal: 'a' | 'b') => (
    <Playback>
      <Uploads>{paddedTile(normal, animation)}</Uploads>
    </Playback>
  );
  const renderer = await ReactThreeTestRenderer.create(view('a'));
  const meshes = () => renderer.scene.findAllByType('Mesh').length;
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  await finishAll();
  await vi.waitFor(() => expect(meshes()).toBe(1));
  const replaceNormal = async () => {
    await renderer.update(view('b'));
    await vi.waitFor(() => expect(pending).toHaveLength(4));
  };
  const sourceUAt = (seconds: number) => {
    writeAt(seconds);
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    return mesh.geometry.getAttribute('attrib_F').getX(0);
  };
  return { renderer, meshes, replaceNormal, finishAll, sourceUAt };
}

describe('an edit of the normal map of a padded tile run', () => {
  it('keeps playing on the same sheet while the replacement normal map uploads', async () => {
    const animation = { columns: 2, separation: ORIGIN, speed: 1, mode: 0, durations: [1, 1] };
    const { renderer, replaceNormal, finishAll, sourceUAt } = await mountPaddedTile(animation);
    expect(sourceUAt(0)).toBeCloseTo(1 / 12);
    await replaceNormal();
    expect(sourceUAt(1)).toBeCloseTo(7 / 12);
    await finishAll();
    expect(sourceUAt(1.5)).toBeCloseTo(7 / 12);
    expect(sourceUAt(2)).toBeCloseTo(1 / 12);
    await renderer.unmount();
  });

  it('keeps the copy of the replaced map until the swap, and disposes it once', async () => {
    const bind = vi.spyOn(CanvasTextureBinding.prototype, 'bind');
    const { renderer, meshes, replaceNormal, finishAll } = await mountPaddedTile(null);
    const replaced = vi.spyOn(bind.mock.lastCall![2]!.normal!, 'dispose');
    await replaceNormal();

    expect(meshes()).toBe(1);
    expect(replaced).not.toHaveBeenCalled();
    await finishAll();
    expect(meshes()).toBe(1);
    expect(replaced).toHaveBeenCalledOnce();
    await renderer.unmount();
  });
});
