/**
 * The normal and specular maps a CanvasTexture gives a textured canvas item. Godot samples them raw
 * with the item's sampler, at the diffuse texture's uv (`canvas.glsl:654,679`), so each takes the
 * same sampler and no window of its own: the item reads them through the diffuse map's uv.
 */

import { useLayoutEffect, useMemo } from 'react';
import { useTexture2DRid, type CanvasTextureAtlas, type CanvasTextureSlot } from '../resources/useTexture2D';
import { atlasCellRect, atlasTextureLayout } from '../resources/textures/atlastexture/decode';
import { regionUvWindow } from './uvWindow';
import * as THREE from 'three';
import { AnimatedTextureProxy } from '../resources/textures/animatedtexture/proxy';
import type { ImageSize } from '../resources/formats/image/imageSize';
import { canvasTextureSpecular } from '../resources/textures/canvastexture/decode';
import { useRawCanvas2DTexture } from './canvas2DTextureDecode';
import type { CanvasItemTextureSampler } from './canvasItemTextureSampler';
import type { CanvasItemSurface } from './lighting2d/normalMappedLighting';

/**
 * Hands `onSurface` the maps of `slot`, and null while its normal map has not resolved or on unmount.
 * An item mounts it only while its CanvasTexture names a normal map, without which Godot shades none,
 * so an item without one runs none of the texture hooks.
 */
export function CanvasItemSurfaceSource({
  slot,
  sampler,
  onSurface,
  diffuse,
}: {
  slot: CanvasTextureSlot;
  diffuse?: THREE.Texture | null;
  sampler: CanvasItemTextureSampler;
  onSurface: (surface: CanvasItemSurface | null) => void;
}) {
  const surface = useCanvasItemSurface(slot, sampler, diffuse);
  useLayoutEffect(() => {
    onSurface(surface);
    return () => onSurface(null);
  }, [surface, onSurface]);
  return null;
}

function useCanvasItemSurface(
  slot: CanvasTextureSlot,
  sampler: CanvasItemTextureSampler,
  diffuse?: THREE.Texture | null
): CanvasItemSurface | null {
  const { texture } = slot;
  // Raw in either colour space: the canvas binds a normal and a specular map's own view
  // (`texture_storage.cpp:767,780`).
  const normal = useTexture2DRid(slot.normalTexture, 'plain', { drawBase: false });
  const specular = useTexture2DRid(slot.specularTexture, 'plain', { drawBase: false });
  const normalMap = useRawCanvas2DTexture(normal.texture, sampler);
  const specularMap = useRawCanvas2DTexture(specular.texture, sampler);
  const window = useSurfaceWindow(slot.atlas, diffuse instanceof AnimatedTextureProxy ? diffuse : null);
  return useMemo(
    () => (normalMap ? { normalMap, specularMap, specular: canvasTextureSpecular(texture), window } : null),
    [normalMap, specularMap, texture, window]
  );
}

/** The cell's UVs in the whole sheet both map RIDs sample (canvas.glsl:654,679). */
function useSurfaceWindow(
  atlas: CanvasTextureAtlas | undefined,
  diffuse: AnimatedTextureProxy | null
): THREE.Vector4 | undefined {
  const window = useMemo(() => {
    if (!atlas) return undefined;
    const value = new THREE.Vector4(1, 1, 0, 0);
    writeSurfaceWindow(value, atlas, diffuse?.displayedSheetSize ?? atlas.sheetSize);
    const { width, height } = atlas.texture.region;
    if (diffuse && (width || height)) return value;
    return value.x === 1 && value.y === 1 && value.z === 0 && value.w === 0 ? undefined : value;
  }, [atlas, diffuse]);
  useLayoutEffect(() => {
    if (!atlas || !diffuse || !window) return undefined;
    const read = () => {
      if (diffuse.hasBacking && diffuse.displayedSheetSize)
        writeSurfaceWindow(window, atlas, diffuse.displayedSheetSize);
    };
    read();
    return diffuse.onDraw(read);
  }, [atlas, diffuse, window]);
  return window;
}

function writeSurfaceWindow(value: THREE.Vector4, atlas: CanvasTextureAtlas, size: ImageSize): void {
  const layout = atlasTextureLayout(atlas.texture, size);
  if (!layout) return;
  const { repeat, offset } = regionUvWindow(atlasCellRect(layout), { x: size.width, y: size.height });
  value.set(repeat.x, repeat.y, offset.x, offset.y);
}
