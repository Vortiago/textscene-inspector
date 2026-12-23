import ReactThreeTestRenderer from '@react-three/test-renderer';
import { act } from 'react';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TextureRect } from '../../../nodes/2d/ui/texturerect/Component';
import { TextureButton } from '../../../nodes/2d/ui/texturebutton/Component';
import { NinePatchRect } from '../../../nodes/2d/ui/ninepatchrect/Component';
import { TextureProgressBar } from '../../../nodes/2d/ui/textureprogressbar/Component';
import { GraphFrame } from '../../../nodes/2d/ui/graphframe/Component';
import { AlphaCheckerboardQuad } from '../../../nodes/2d/ui/shared/AlphaCheckerboardQuad';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { referenceIn } from '../../../resources/reading/scopedReference.testkit';
import { subResource } from '../../../testing/subResource';
import { styleBoxTextureBox } from '../../../resources/styles/stylebox/resolved';
import { decodeStyleBoxTexture } from '../../../resources/styles/stylebox/texture';
import { decodeAtlasTexture } from '../../../resources/textures/atlastexture/decode';
import { texture2DPlaceholder } from '../../../resources/textures/texture2DPlaceholder';
import { reportedSizeOf } from './rectTexture';
import { StyleBoxQuad } from './StyleBoxQuad';
import {
  emptyIcon,
  findIconMeshes,
  gradientIcon,
  iconUploads,
  OWN_ICON_REF,
  OWN_ICON_SCOPE,
} from './testing/ownIcon';
import { painterEnv } from './testing/painterProps';
import { controlNode, solveNode, withThemeItems } from './testing/solveNode';

const rect = { x: 0, y: 0, w: 128, h: 64 };
const empty = emptyIcon(undefined, 'NoiseTexture2D', [rect.w, rect.h]);
const image = (side: number) => new THREE.DataTexture(new Uint8Array(side * side * 4), side, side);

it.each(['resizer', 'checker'])(
  'keeps the %s dimensions and window with the last complete PNG',
  async (kind) => {
    const uploads = iconUploads();
    const fake = createFakeResourceLoader();
    const path = OWN_ICON_SCOPE.externalResources[0]!.path;
    const small = image(16);
    const large = image(1024);
    fake.textures.seed(path, small);
    const icon = { ref: OWN_ICON_REF, resources: OWN_ICON_SCOPE, isHeldLocally: true };
    const node = controlNode('F', 'GraphFrame', { resizable: true, autoshrinkEnabled: false });
    const solved = withThemeItems({ ...solveNode(), node, path: node.name, icons: { resizer: icon } });
    const initial = kind === 'resizer' ? { x: 0, y: 0, w: 200, h: 100 } : rect;
    const scene = (bounds: typeof rect) =>
      uploads.wrap(
        <ResourceLoaderProvider loader={fake.loader}>
          {kind === 'resizer' ? (
            <GraphFrame {...painterEnv()} solveNode={solved} rect={bounds} renderOrder={0} />
          ) : (
            <AlphaCheckerboardQuad
              width={bounds.w}
              height={bounds.h}
              color={new THREE.Color()}
              opacity={1}
              renderOrder={0}
              themed={icon}
            />
          )}
        </ResourceLoaderProvider>
      );
    const renderer = await ReactThreeTestRenderer.create(scene(initial));
    function check(texture: THREE.DataTexture, bounds = initial) {
      const mesh = findIconMeshes(renderer.scene)[0] as THREE.Mesh<
        THREE.PlaneGeometry,
        THREE.MeshBasicMaterial
      >;
      const map = mesh.material.map!;
      const side = texture.image.width;
      expect(map.source.uuid).toBe(texture.source.uuid);
      expect(map.colorSpace).toBe(THREE.NoColorSpace);
      if (kind === 'resizer') {
        expect(mesh.geometry.parameters).toMatchObject({ width: side, height: side });
        expect(mesh.parent!.position.toArray()).toEqual([bounds.w - side, side - bounds.h, 0]);
      } else {
        expect(map.repeat.toArray()).toEqual([bounds.w / side, bounds.h / side]);
        expect(map.offset.toArray()).toEqual([0, 1 - bounds.h / side]);
        expect(map.wrapS).toBe(THREE.RepeatWrapping);
      }
      return map.uuid;
    }
    const original = check(small);
    act(() => {
      fake.textures.clearCache(path);
      fake.textures._resolve(path, large);
    });
    expect(uploads.queue.tick(0)).toBe(1);
    expect(uploads.gpu.rowsCopied()).toBe(512);
    expect(check(small)).toBe(original);
    const resized = { ...initial, w: 97, h: 43 };
    await renderer.update(scene(resized));
    expect(check(small, resized)).toBe(original);
    await renderer.update(scene(initial));
    expect(check(small)).toBe(original);
    await uploads.drain();
    expect(uploads.gpu.rowsCopied()).toBe(1024);
    expect(check(large)).not.toBe(original);
    expect(small.repeat.toArray()).toEqual([1, 1]);
    expect(large.repeat.toArray()).toEqual([1, 1]);
    await renderer.unmount();
    expect(uploads.gpu.allocated()).toBe(0);
  }
);

it('places a scaled icon by the source region when a negative margin leaves its reported size zero', async () => {
  const themed = emptyIcon({ region: 'Rect2(1, 2, 1, 1)', margin: 'Rect2(0, 0, -0.5, -0.5)' });
  const renderer = await ReactThreeTestRenderer.create(
    <AlphaCheckerboardQuad
      width={80}
      height={60}
      color={new THREE.Color()}
      opacity={1}
      renderOrder={0}
      themed={themed}
    />
  );
  const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh<
    THREE.PlaneGeometry,
    THREE.MeshBasicMaterial
  >;
  expect(mesh.geometry.parameters).toMatchObject({ width: 80, height: 60 });
  expect(mesh.parent!.position.length()).toBe(0);
  expect(mesh.material.map!.repeat.toArray()).toEqual([0.25, 0.25]);
  expect(mesh.material.map!.offset.toArray()).toEqual([0.25, 0.25]);
  await renderer.unmount();
});

describe('reportedSizeOf', () => {
  const sheet = { width: 64, height: 48 };
  const atlas = (region: string) => decodeAtlasTexture({ atlas: 'ExtResource("a")', region });

  it('is the cell of an uncut sheet, and the sheet on an axis the region leaves at 0', () => {
    expect(reportedSizeOf(sheet, atlas('Rect2(4, 2, 24, 0)'))).toEqual({ width: 24, height: 48 });
  });

  it('is the image of a texture with no atlas', () => {
    expect(reportedSizeOf(sheet, undefined)).toBe(sheet);
  });

  it('is nothing before the image loads', () => {
    expect(reportedSizeOf(undefined, atlas('Rect2(0, 0, 24, 20)'))).toBeUndefined();
  });
});

describe('a radial atlas fill uploading its sheet', () => {
  const path = 'res://fill.png';
  const externalResources = ['a', 'b'].map((id) => ({ id, type: 'Texture2D', path }));

  function bar(id: string, region: string | undefined, value: number, wrap = false) {
    const atlas = subResource('AtlasTexture', 'cell', { atlas: `ExtResource("${id}")`, region });
    const canvas = subResource('CanvasTexture', 'canvas', { diffuse_texture: 'SubResource("cell")' });
    const resources = { externalResources, internalResources: [atlas, canvas] };
    const node = controlNode('Bar', 'TextureProgressBar', {
      textureProgress: wrap
        ? 'SubResource("canvas")'
        : region
          ? 'SubResource("cell")'
          : `ExtResource("${id}")`,
      value,
      fillMode: 4,
    });
    const solved = { ...solveNode(), node, path: node.name, resources };
    return <TextureProgressBar {...painterEnv()} solveNode={solved} rect={rect} renderOrder={0} />;
  }

  it.each([
    { reassign: false, wrap: false },
    { reassign: true, wrap: false },
    { reassign: false, wrap: true },
  ])(
    'retains the sheet dimensions only for the same binding (reassign $reassign, canvas $wrap)',
    async ({ reassign, wrap }) => {
      const uploads = iconUploads();
      const fake = createFakeResourceLoader();
      const small = image(16);
      const large = image(1024);
      fake.textures.seed(path, small);
      const scene = (id: string) =>
        uploads.wrap(
          <ResourceLoaderProvider loader={fake.loader}>
            {bar(id, 'Rect2(4, 2, 0, 8)', 50, wrap)}
          </ResourceLoaderProvider>
        );
      const renderer = await ReactThreeTestRenderer.create(scene('a'));
      function check(texture: THREE.DataTexture) {
        const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh<
          THREE.BufferGeometry,
          THREE.MeshBasicMaterial
        >;
        expect(mesh.material.map!.source.uuid).toBe(texture.source.uuid);
        const side = texture.image.width;
        const position = mesh.geometry.getAttribute('position');
        expect([position.getX(1), position.getY(2)]).toEqual([side, 8]);
        const uv = mesh.geometry.getAttribute('uv');
        if (wrap) {
          expect([uv.getX(0), uv.getY(0), uv.getX(1), uv.getY(uv.count - 1)]).toEqual([0.5, 1, 1, 0.5]);
        } else {
          expect([uv.getX(0), uv.getY(0), uv.getY(2)]).toEqual([4 / side, 1 - 2 / side, 1 - 10 / side]);
        }
        return mesh.material.map!.uuid;
      }
      const first = check(small);
      act(() => {
        fake.textures.clearCache(path);
        fake.textures._resolve(path, large);
      });
      expect(uploads.queue.tick(0)).toBe(1);
      expect(uploads.gpu.rowsCopied()).toBe(512);
      expect(check(small)).toBe(first);
      if (reassign) {
        await renderer.update(scene('b'));
        expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
      }
      await uploads.drain();
      expect(uploads.gpu.rowsCopied()).toBe(1024);
      expect(check(large)).not.toBe(first);
      await renderer.unmount();
      expect(uploads.gpu.allocated()).toBe(0);
    }
  );

  it('retains a bare sheet across full and partial radial fills during the same upload', async () => {
    const uploads = iconUploads();
    const fake = createFakeResourceLoader();
    const small = image(16);
    const large = image(1024);
    fake.textures.seed(path, small);
    const scene = (value: number) =>
      uploads.wrap(
        <ResourceLoaderProvider loader={fake.loader}>{bar('a', undefined, value)}</ResourceLoaderProvider>
      );
    const renderer = await ReactThreeTestRenderer.create(scene(50));
    function check(texture: THREE.DataTexture) {
      const { material, geometry } = renderer.scene.findByType('Mesh').instance as THREE.Mesh<
        THREE.BufferGeometry,
        THREE.MeshBasicMaterial
      >;
      expect(material.map!.source.uuid).toBe(texture.source.uuid);
      const { width, height } = texture.image;
      if (geometry instanceof THREE.PlaneGeometry) {
        expect(geometry.parameters).toMatchObject({ width, height });
      } else {
        const positions = geometry.getAttribute('position');
        expect([positions.getX(1), positions.getY(2)]).toEqual([width, height]);
      }
    }
    check(small);
    act(() => {
      fake.textures.clearCache(path);
      fake.textures._resolve(path, large);
    });
    expect(uploads.queue.tick(0)).toBe(1);
    expect(uploads.gpu.rowsCopied()).toBe(512);
    check(small);
    await renderer.update(scene(100));
    check(small);
    await renderer.update(scene(50));
    check(small);
    await uploads.drain();
    expect(uploads.gpu.rowsCopied()).toBe(1024);
    check(large);
    await renderer.unmount();
  });

  it('never treats a completed crop as the sheet of a pending partial fill', async () => {
    const uploads = iconUploads();
    const fake = createFakeResourceLoader();
    const sheet = image(1024);
    fake.textures.seed(path, sheet);
    const scene = (value: number) =>
      uploads.wrap(
        <ResourceLoaderProvider loader={fake.loader}>
          {bar('a', 'Rect2(4, 2, 8, 8)', value)}
        </ResourceLoaderProvider>
      );
    const renderer = await ReactThreeTestRenderer.create(scene(100));
    const mesh = () =>
      renderer.scene.findByType('Mesh').instance as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    expect(mesh().material.map!.image).toMatchObject({ width: 8, height: 8 });
    await renderer.update(scene(50));
    expect(uploads.queue.tick(0)).toBe(1);
    expect(uploads.gpu.rowsCopied()).toBe(512);
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
    await uploads.drain();
    expect(uploads.gpu.rowsCopied()).toBe(1024);
    expect(mesh().material.map!.source.uuid).toBe(sheet.source.uuid);
    expect(mesh().geometry.getAttribute('uv').getX(0)).toBe(8 / 1024);
    await renderer.unmount();
    expect(uploads.gpu.allocated()).toBe(0);
  });
});

it('uploads the clamped progress view once and drops it on reassignment of the same file', async () => {
  const uploads = iconUploads();
  const fake = createFakeResourceLoader();
  const path = 'res://fill.png';
  const resources = {
    internalResources: [],
    externalResources: ['a', 'b'].map((id) => ({ id, type: 'Texture2D', path })),
  };
  function scene(textureProgress: string, value = 50) {
    const node = controlNode('Bar', 'TextureProgressBar', { textureProgress, value, textureRepeat: 2 });
    const solved = { ...solveNode(), node, path: node.name, resources };
    return uploads.wrap(
      <ResourceLoaderProvider loader={fake.loader}>
        <TextureProgressBar {...painterEnv()} solveNode={solved} rect={rect} renderOrder={0} />
      </ResourceLoaderProvider>
    );
  }
  fake.textures.seed(path, image(16));
  const renderer = await ReactThreeTestRenderer.create(scene('ExtResource("a")'));
  function check(side: number, ratio = 0.5) {
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh<
      THREE.PlaneGeometry,
      THREE.MeshBasicMaterial
    >;
    expect(mesh.geometry.parameters).toMatchObject({ width: side * ratio, height: side });
    const map = mesh.material.map!;
    expect(map.image).toMatchObject({ width: side, height: side });
    expect(map.repeat.toArray()).toEqual([ratio, 1]);
    expect(map.wrapS).toBe(THREE.ClampToEdgeWrapping);
    return map.uuid;
  }
  const original = check(16);
  act(() => {
    fake.textures.clearCache(path);
    fake.textures._resolve(path, image(1024));
  });
  expect(uploads.queue.tick(0)).toBe(1);
  expect(uploads.gpu.rowsCopied()).toBe(512);
  expect(check(16)).toBe(original);
  await renderer.update(scene('ExtResource("a")', 25));
  expect(check(16, 0.25)).toBe(original);
  await renderer.update(scene('ExtResource("b")'));
  expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  await uploads.drain();
  expect(uploads.gpu.rowsCopied()).toBe(1024);
  expect(check(1024)).not.toBe(original);
  expect(uploads.queue.hasPending).toBe(false);
  await renderer.unmount();
  expect(uploads.gpu.allocated()).toBe(0);
});

it.each(['NinePatchRect', 'StyleBoxTexture'])(
  'bounds %s tiling on a fractional atlas strip',
  async (name) => {
    function scene(mode: number, margin = 0.99, center = true) {
      const { ref, resources } = emptyIcon(
        {
          region: 'Rect2(0,0,2,2)',
          margin: `Rect2(${margin},${margin},1,1)`,
        },
        'GradientTexture2D',
        [4, 4]
      );
      const bounds = { ...rect, h: 128 };
      if (name === 'StyleBoxTexture') {
        const data = decodeStyleBoxTexture(
          {
            texture_margin_left: '1',
            texture_margin_top: '1',
            axis_stretch_horizontal: String(mode),
            axis_stretch_vertical: String(mode),
            draw_center: String(center),
          },
          referenceIn(ref, [], resources.internalResources)
        );
        return <StyleBoxQuad styleBox={styleBoxTextureBox(data)} rect={bounds} renderOrder={0} />;
      }
      const node = controlNode('Patch', name, {
        texture: ref,
        patchMarginLeft: 1,
        patchMarginTop: 1,
        axisStretchHorizontal: mode,
        axisStretchVertical: mode,
        drawCenter: center,
      });
      return (
        <NinePatchRect
          {...painterEnv()}
          solveNode={{ ...solveNode(), node, resources, path: node.name }}
          rect={bounds}
          renderOrder={0}
        />
      );
    }
    const renderer = await ReactThreeTestRenderer.create(scene(1, 0));
    const mesh = () =>
      renderer.scene.findByType('Mesh').instance as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    expect(mesh().geometry.getAttribute('position').count).toBe(4);
    const material = mesh().material;
    expect(material.customProgramCacheKey()).toContain('godot-nine-patch-tile');
    for (const mode of [1, 2]) {
      await renderer.update(scene(mode));
      expect(mesh().material).toBe(material);
      const { geometry } = mesh();
      expect(geometry.getIndex()!.count).toBe(6);
      for (const axis of ['patchX', 'patchY']) {
        const tile = geometry.getAttribute(axis);
        expect(tile.count).toBe(4);
        expect(tile.getX(0)).toBeCloseTo(64.64);
        expect(1 / tile.getY(0) - tile.getZ(0)).toBeCloseTo(0.01, 6);
      }
      const modes = geometry.getAttribute('patchModes');
      expect([modes.getX(0), modes.getY(0), modes.getZ(0)]).toEqual([mode, mode, 1]);
      const region = geometry.getAttribute('patchRegion');
      expect(region.getZ(0)).toBeCloseTo(1.01 / 4);
      expect(region.getW(0)).toBeCloseTo(1.01 / 4);
    }
    await renderer.update(scene(1, 0.99, false));
    expect(mesh().geometry.getAttribute('patchModes').getZ(0)).toBe(0);
    await renderer.update(scene(0));
    expect(mesh().material.customProgramCacheKey()).not.toContain('godot-nine-patch-tile');
    expect(mesh().geometry.getAttribute('patchX')).toBeUndefined();
    await renderer.unmount();
  }
);

describe.each([
  ['TextureRect', TextureRect],
  ['TextureButton', TextureButton],
  ['NinePatchRect', NinePatchRect],
  ['StyleBoxTexture', null],
  ['TextureProgressBar', TextureProgressBar],
] as const)('%s upload handoff', (name, Painter) => {
  const progress = Painter === TextureProgressBar;

  it.each(['empty noise', 'reassignment', 'same resource'])(
    'shows only complete images from the current binding during a replacement (%s)',
    async (change) => {
      const uploads = iconUploads();
      const keep = change === 'same resource';
      function scene(initial: boolean) {
        const disabled = initial && change === 'empty noise';
        const normal = gradientIcon(initial && !keep && !disabled ? 'old' : 'normal', !initial || disabled);
        const internalResources = [
          ...empty.resources.internalResources,
          ...normal.resources.internalResources,
        ];
        const texture = disabled ? empty.ref : normal.ref;
        if (!Painter) {
          const ref = referenceIn(texture, [], internalResources);
          const box = styleBoxTextureBox(decodeStyleBoxTexture({}, ref));
          return uploads.wrap(<StyleBoxQuad styleBox={box} rect={rect} renderOrder={0} />);
        }
        const node = controlNode('Control', name, {
          texture,
          textureNormal: normal.ref,
          textureDisabled: empty.ref,
          disabled,
          stretchMode: 0,
          textureUnder: texture,
          textureProgress: texture,
          textureOver: texture,
          value: 50,
          textureRepeat: 2,
        });
        const resources = { internalResources, externalResources: [] };
        const solved = { ...solveNode(), node, path: node.name, resources };
        return uploads.wrap(<Painter {...painterEnv()} solveNode={solved} rect={rect} renderOrder={0} />);
      }
      const renderer = await ReactThreeTestRenderer.create(scene(true));
      const maps = () =>
        renderer.scene
          .findAllByType('Mesh')
          .map(({ instance }) => instance as THREE.Mesh)
          .filter((mesh) => mesh.visible)
          .map((mesh) => (mesh.material as THREE.MeshBasicMaterial).map! as THREE.DataTexture);
      const first = maps();
      expect(first).toHaveLength(progress ? 3 : 1);
      if (change === 'empty noise') {
        for (const map of first) expect(map.source).toBe(texture2DPlaceholder().source);
        if (Painter === TextureButton) expect(first[0]!.repeat.toArray()).toEqual([32, 16]);
      } else {
        for (const map of first) expect(map.image.data?.[0]).toBe(255);
      }
      await renderer.update(scene(false));
      expect(uploads.queue.tick(0)).toBe(1);
      expect(uploads.gpu.rowsCopied()).toBe(512);
      expect(uploads.queue.hasPending).toBe(true);
      expect(maps().map((map) => map.uuid)).toEqual(keep ? first.map((map) => map.uuid) : []);
      if (progress) {
        // The clamped progress view and repeating outer layers need two GPU textures.
        expect(uploads.queue.tick(0)).toBe(1);
        expect(uploads.queue.tick(0)).toBe(1);
        expect(uploads.gpu.rowsCopied()).toBe(1536);
        await act(async () => {});
        expect(maps()).toHaveLength(keep ? 3 : 2);
        if (keep) expect(maps()[1]!.uuid).toBe(first[1]!.uuid);
      }
      await uploads.drain();
      if (progress) {
        expect(uploads.gpu.rowsCopied()).toBe(2048);
        expect(maps()[1]!.repeat.toArray()).toEqual([0.5, 1]);
      }
      expect(uploads.queue.hasPending).toBe(false);
      expect(maps()).toHaveLength(first.length);
      for (const map of maps()) {
        expect(map.image.data?.[1]).toBe(255);
        expect(uploads.gpu.storageOf(map)?.writesPerRow.every((count) => count === 1)).toBe(true);
      }
      await renderer.unmount();
      expect(uploads.gpu.allocated()).toBe(0);
    }
  );
});
