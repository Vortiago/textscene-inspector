import { useEffect } from 'react';
import type * as THREE from 'three';
import { sharedDefaultTextures } from '../shaders/uniforms/defaultTextures.js';
import { zeroRowTextures } from '../shaders/template/rowStore.js';
import { placeholderTextures } from '../shaders/template/placeholderTextures.js';
import { releaseProceduralTextures } from '../resources/textures/proceduralTextureCache.js';
import { useDisposeOnRelease } from './useDisposeOnRelease.js';

/** The part of three's per-renderer state of a texture that holds its GL handle. */
export interface TextureHandle {
  __version?: number;
  __webglTexture?: WebGLTexture;
}

/** @perFrame */
export function handleOf(renderer: THREE.WebGLRenderer, texture: THREE.Texture): TextureHandle {
  return renderer.properties.get(texture) as TextureHandle;
}

/**
 * Points `slot` at `texture`'s GL handle on `renderer`.
 * @perFrame
 */
export function showInSlot(renderer: THREE.WebGLRenderer, slot: THREE.Texture, texture: THREE.Texture): void {
  handleOf(renderer, slot).__webglTexture = handleOf(renderer, texture).__webglTexture;
}

/** Takes `slot` off `texture` before it is freed: binding a deleted texture is an error. */
export function leaveSlot(renderer: THREE.WebGLRenderer, slot: THREE.Texture, texture: THREE.Texture): void {
  const shown = handleOf(renderer, slot);
  if (shown.__webglTexture === handleOf(renderer, texture).__webglTexture) delete shown.__webglTexture;
}

/**
 * Written only by `releasedOnUnmount`, and never cleared. three leaves a dispose listener that closes
 * over each renderer that uploads a texture (r187 `WebGLTextures.js:780`), so a texture that outlives
 * its canvas keeps that renderer reachable until the renderer's own dispose. These stay shared, not
 * per renderer like a pass, as a uniform getter and three's `UniformsLib` read them with no renderer
 * at hand.
 */
const releasedTextures = new Set<Pick<THREE.Texture, 'dispose'>>();

/**
 * `texture`, which each canvas that unmounts frees from every renderer, or a cache that frees its own.
 *
 * @canonical A texture every material samples as one object
 * @perFrame
 */
export function releasedOnUnmount<T extends Pick<THREE.Texture, 'dispose'>>(texture: T): T {
  releasedTextures.add(texture);
  return texture;
}

const proceduralCache = { dispose: releaseProceduralTextures };

/**
 * Frees each `releasedOnUnmount` texture when the canvas it sits in unmounts. A dispose reaches every
 * renderer, so a live canvas would upload each texture again. Both apps show one canvas at a time,
 * so the canvas that follows uploads them once, as it would anyway. The renderer's own dispose frees
 * only its GL copies (r187 `WebGLTextures.js:391-414`), so this still frees each cache that frees its own.
 */
export function SharedTextureRelease(): null {
  // Disposing a procedural source mid-upload would delete every canvas's partially filled storage.
  useDisposeOnRelease(proceduralCache);
  useEffect(
    () => () => {
      const shaderTextures = [...sharedDefaultTextures(), ...zeroRowTextures(), ...placeholderTextures()];
      for (const texture of [...releasedTextures, ...shaderTextures]) texture.dispose();
    },
    []
  );
  return null;
}
