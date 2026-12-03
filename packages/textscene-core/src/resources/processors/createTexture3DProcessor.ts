/**
 * Factory for creating 3D texture processors, the image3d slice's loader-facing adapter
 * (`resources/formats/image3d/`, ADR-0031). It cuts an image into the slices its **Import
 * sidecar** names, as Godot's layered importer does.
 */

import * as THREE from 'three';
import type { FileEventBus } from '../FileEventBus';
import type { ResourceEventBus } from '../ResourceEventBus';
import { createResourceProcessor, type ResourceProcessor } from '../createResourceProcessor';
import type { DependencyGraph } from '../dependencyGraph';
import { decodeExr, isOpenExr } from '../formats/image2darray/exr';
import { decodeImagePixels, getMimeType, isTexturePath } from '../formats/image/textureProcessing';
import { sliceImage, type LayeredTexels } from '../textures/layeredTexels';
import type { ImportSlices } from '../../godot/import/layeredTextureImport';
import { dataTexture3D } from '../textures/dataTexture3D';
import { readLayeredImport } from './readLayeredImport';
import { importTexture3D } from '../../parser/importParser';
import { volumeMipChain, type VolumeLevel } from '../processing/volumeMipChain';

export function createTexture3DProcessor(
  fileEventBus: FileEventBus | undefined,
  eventBus: ResourceEventBus,
  dependencies: DependencyGraph
): ResourceProcessor<THREE.Data3DTexture> {
  return createResourceProcessor({
    fileEventBus,
    eventBus,
    resourceType: 'texture3d',
    readsFile: (path) => isOpenExr(path) || isTexturePath(path),
    shouldProcess: (_path, data) => data instanceof ArrayBuffer,
    process: async (path, data) => {
      const { slices, hasMipmaps } = await readLayeredImport(
        { assetPath: path, dependent: { busType: 'texture3d', key: path }, fileEventBus, dependencies },
        importTexture3D,
        'a 3D texture'
      );
      const volume = await decodeVolume(path, data as ArrayBuffer, slices, eventBus.getThreeManager());
      if (!volume) throw new Error(`${path} is too small for ${slices.horizontal}x${slices.vertical} slices`);
      const { texels, width, height, depth } = volume;
      const texture = dataTexture3D(texels, width, height, depth, THREE.RGBAFormat);
      if (hasMipmaps) holdMipmapsUntilRead(texture, { data: texels, width, height, depth });
      return texture;
    },
    dispose: (texture) => texture.dispose(),
  });
}

/** The slices of the image at `path`: half-float bits for an OpenEXR, else bytes. Null when a slice is empty. */
async function decodeVolume(
  path: string,
  data: ArrayBuffer,
  slices: ImportSlices,
  manager: THREE.LoadingManager
): Promise<LayeredTexels<Uint16Array | Uint8Array> | null> {
  if (isOpenExr(path)) return sliceImage(await decodeExr(data), slices);
  return sliceImage(await decodeImagePixels(data, getMimeType(path), manager), slices);
}

// Built on the first read: a volume only the fog reads never uploads, and a 128³ chain takes 0.3 s.
function holdMipmapsUntilRead(texture: THREE.Data3DTexture, base: VolumeLevel): void {
  let levels: VolumeLevel[] | undefined;
  Object.defineProperty(texture, 'mipmaps', {
    get: () => (levels ??= [base, ...volumeMipChain(base)]),
    set: (assigned: VolumeLevel[]) => {
      levels = assigned;
    },
    configurable: true,
  });
}
