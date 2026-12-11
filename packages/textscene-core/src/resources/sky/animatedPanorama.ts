import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { TextureFilter } from '../../godot/rendering/materials/textureFilter';
import { AnimatedTextureProxy } from '../textures/animatedtexture/proxy';
import { godotTextureFilterState } from '../textures/godotTextureFilter';
import { textureView, type ViewSampler } from '../textures/textureView';

const byFilter = perObject((_source: AnimatedTextureProxy) => new Map<boolean, AnimatedTextureProxy>());

export function panoramaSampler(colorSpace: THREE.ColorSpace, linear: boolean): ViewSampler {
  return {
    colorSpace,
    wrap: THREE.RepeatWrapping,
    filter: godotTextureFilterState(linear ? TextureFilter.LINEAR : TextureFilter.NEAREST),
  };
}

export function animatedSkyPanorama(
  source: THREE.Texture | null,
  linear: boolean
): AnimatedTextureProxy | null {
  if (!(source instanceof AnimatedTextureProxy)) return null;
  const held = byFilter(source);
  const existing = held.get(linear);
  if (existing) return existing;
  const view = textureView(
    source,
    panoramaSampler(THREE.SRGBColorSpace, linear),
    true
  ) as AnimatedTextureProxy;
  held.set(linear, view);
  const dispose = () => {
    if (held.get(linear) === view) held.delete(linear);
    view.removeEventListener('dispose', dispose);
  };
  view.addEventListener('dispose', dispose);
  return view;
}
