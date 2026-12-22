/**
 * A Button-family painter's own `icon` property in a test: a seeded Texture2D resource, the providers
 * that resolve it, and the quads it draws. `OWN_ICON_REF` and `OWN_ICON_SCOPE` go on the solve node.
 */
import { act, type ReactElement } from 'react';
import { onTestFinished, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { SceneResourcesProvider } from '../../../SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { bundledRunMeshes } from './bundledRunStub';
import { subResource } from '../../../../testing/subResource';
import type { ThemedIconRef } from '../solveTree';
import { fakeWebGLTextures } from '../../../tiledUpload/fakeWebGLTextures.testkit';
import { TiledUploadQueue } from '../../../tiledUpload/TiledUploadQueue';
import { TiledUploadContext } from '../../../tiledUpload/TiledUploadContext';
import * as gradientBuild from '../../../../resources/textures/gradienttexture2d/build';
import { colourDataTexture } from '../../../../resources/textures/colourDataTexture';

const OWN_ICON_PATH = 'res://icon.png';

export const OWN_ICON_REF = 'ExtResource("1")';

export const OWN_ICON_SCOPE = {
  externalResources: [{ id: '1', type: 'Texture2D', path: OWN_ICON_PATH }],
  internalResources: [],
};

/** @canonical A solid gradient icon small enough to draw at once or large enough to upload in bands */
export function gradientIcon(id: string, large: boolean): ThemedIconRef {
  const size = large ? '1024' : '16';
  const color = large ? '0, 1, 0, 1' : '1, 0, 0, 1';
  const internalResources = [
    subResource('Gradient', 'ramp', { colors: `PackedColorArray(${color}, ${color})` }),
    subResource('GradientTexture2D', id, {
      gradient: 'SubResource("ramp")',
      width: size,
      height: size,
    }),
  ];
  return {
    ref: `SubResource("${id}")`,
    resources: { internalResources, externalResources: [] },
    isHeldLocally: true,
  };
}

/** @canonical Hold a native painter's icon uploads between edits and complete them on demand */
export function iconUploads() {
  // A solid gradient needs just the first pixel to fill the whole upload.
  const rasterize = gradientBuild.rasterizeGradientTexture2D;
  const spy = vi.spyOn(gradientBuild, 'rasterizeGradientTexture2D').mockImplementation((tex, gradient) => {
    const pixel = rasterize({ ...tex, width: 1, height: 1 }, gradient);
    const data = new Uint32Array(tex.width * tex.height);
    data.fill(new Uint32Array(pixel.image.data!.buffer)[0]!);
    return colourDataTexture(new Uint8Array(data.buffer), tex.width, tex.height, 'RGBA8');
  });
  onTestFinished(() => spy.mockRestore());
  const gpu = fakeWebGLTextures();
  const queue = new TiledUploadQueue(gpu.renderer, () => 0);
  return {
    gpu,
    queue,
    wrap: (painter: ReactElement) => (
      <TiledUploadContext.Provider value={queue}>{painter}</TiledUploadContext.Provider>
    ),
    drain: () =>
      act(async () => {
        queue.tick(Infinity);
      }),
  };
}

/** @canonical An unconfigured icon or an AtlasTexture over it */
export function emptyIcon(
  atlas?: Record<string, string>,
  type = 'NoiseTexture2D',
  [width, height] = [128, 48]
): ThemedIconRef {
  const sheet = 'SubResource("sheet")';
  const internalResources = [subResource(type, 'sheet', { width: String(width), height: String(height) })];
  if (atlas) internalResources.push(subResource('AtlasTexture', 'cell', { atlas: sheet, ...atlas }));
  return {
    ref: atlas ? 'SubResource("cell")' : sheet,
    resources: { internalResources, externalResources: [] },
    isHeldLocally: true,
  };
}

/** @canonical A loaded gradient icon of a given size or a region of it */
export function sizedIcon([width, height]: [number, number], region?: string): ThemedIconRef {
  const sheet = 'SubResource("sheet")';
  const internalResources = [
    subResource('Gradient', 'ramp'),
    subResource('GradientTexture2D', 'sheet', {
      width: String(width),
      height: String(height),
      gradient: 'SubResource("ramp")',
    }),
  ];
  if (region) internalResources.push(subResource('AtlasTexture', 'cell', { atlas: sheet, region }));
  return {
    ref: region ? 'SubResource("cell")' : sheet,
    resources: { internalResources, externalResources: [] },
    isHeldLocally: true,
  };
}

/** @canonical A loaded icon whose unused atlas cell would cost 32 MiB to crop */
export function oversizedIcon(): ThemedIconRef {
  return sizedIcon([4, 4], 'Rect2(0, 0, 4096, 2048)');
}

/** Renders `painter` with `OWN_ICON_REF` resolving to a texture of `iconSize`. */
export function renderWithOwnIcon(painter: ReactElement, iconSize: { w: number; h: number }) {
  const fake = createFakeResourceLoader();
  const texture = new THREE.Texture();
  (texture as unknown as { image: { width: number; height: number } }).image = {
    width: iconSize.w,
    height: iconSize.h,
  };
  fake.textures.seed(OWN_ICON_PATH, texture);
  return ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider externalResources={OWN_ICON_SCOPE.externalResources}>
        {painter}
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

/** Every icon quad, in draw order. A `ControlQuad` is a `PlaneGeometry`, which `instanceof` misses across two three.js copies, so `.parameters.width` finds it. */
export function findIconMeshes(scene: Awaited<ReturnType<typeof renderWithOwnIcon>>['scene']): THREE.Mesh[] {
  return scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .filter(
      (m) => (m.geometry as unknown as { parameters?: { width?: number } }).parameters?.width !== undefined
    );
}

/** The stub mesh of the first run of the bundled face. The test file mocks `text/BundledCanvasRun` with `BundledRunStub`. */
export function findTextMesh(
  scene: Awaited<ReturnType<typeof renderWithOwnIcon>>['scene']
): THREE.Mesh | undefined {
  return bundledRunMeshes(scene)[0];
}

/** Where `mesh` sits in the scene, parents included. */
export function worldPosition(mesh: THREE.Mesh): THREE.Vector3 {
  mesh.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld);
}

/** The painter output before the texture loads: no loader provider resolves the icon ref. */
export function renderUnloaded(painter: ReactElement) {
  return ReactThreeTestRenderer.create(
    <SceneResourcesProvider externalResources={OWN_ICON_SCOPE.externalResources}>
      {painter}
    </SceneResourcesProvider>
  );
}
