import { useEffect, useLayoutEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { holdUntilReleased } from '../useDisposeOnRelease';
import { CanvasBackBuffer } from './canvasBackBuffer';
import { loadGaussianBlur, STORED_NEAREST, storeLike } from './blurredLevels';
import type { TargetRect } from './copyPlan';
import { standsForRenderTarget } from '../../shaders/uniforms/renderTargetStandIns';
import type { CanvasFrameTarget } from '../canvasGroup/groupEntries';

/** A draw that reads the screen: its `uses_screen_texture_mipmaps`, and the texture its pass binds it to. */
export class ScreenReader {
  private bound: THREE.Texture;

  constructor(
    readonly asksLevels: boolean,
    private readonly bindTexture: (texture: THREE.Texture) => void,
    first: THREE.Texture
  ) {
    this.bound = first;
    bindTexture(first);
  }

  /**
   * Binds `texture`, the back buffer or the canvas behind the reader's group, when it changes.
   * @perFrame
   */
  read(texture: THREE.Texture): void {
    if (texture === this.bound) return;
    this.bound = texture;
    this.bindTexture(texture);
  }
}

/** The canvas behind a group, which a reader in the group reads as Godot's render target. */
function behindGroupTarget(): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(1, 1, STORED_NEAREST);
  standsForRenderTarget(target.texture);
  return target;
}

/** One canvas's screen textures, and the draws its pass plans the copies for. */
export class CanvasScreen {
  readonly backBuffer = new CanvasBackBuffer();
  /** Filled at the start of each group a reader draws in, so no draw reads the target it writes. */
  readonly behindGroup = behindGroupTarget();
  /** Each reading draw's object, written by `useScreenReader` while it is mounted. */
  readonly readers = new Map<THREE.Object3D, ScreenReader>();
  /** Each BackBufferCopy's object and rect, written by `useBackBufferCopy` while it is mounted. */
  readonly copies = new Map<THREE.Object3D, TargetRect>();

  /** Fits the group's read to `frame`, whose storage it copies. */
  fitBehindGroup({ width, height, texture }: CanvasFrameTarget): void {
    const behind = this.behindGroup;
    const isFitted =
      behind.width === width &&
      behind.height === height &&
      behind.texture.type === texture.type &&
      behind.texture.internalFormat === texture.internalFormat &&
      behind.texture.colorSpace === texture.colorSpace;
    if (isFitted) return;
    behind.dispose();
    storeLike(behind.texture, texture);
    behind.setSize(width, height);
  }

  dispose(): void {
    this.backBuffer.dispose();
    this.behindGroup.dispose();
  }
}

/** Written only by `canvasScreenOf`. Collected with its canvas's scene. */
export const canvasScreenOf = perObject((_scene: THREE.Object3D) => new CanvasScreen());

/** The screen of the canvas the caller draws in, held while it is mounted. */
export function useCanvasScreen(): CanvasScreen {
  const scene = useThree((state) => state.scene);
  const screen = canvasScreenOf(scene);
  useEffect(() => holdUntilReleased(screen), [screen]);
  return screen;
}

/** Lists `object` as a draw that reads the screen, while it is mounted. Null lists nothing. */
export function useScreenReader(object: THREE.Object3D | null, reader: ScreenReader | null): void {
  const scene = useThree((state) => state.scene);
  useBlurLoad(reader?.asksLevels ?? false);
  useLayoutEffect(() => {
    if (!object || !reader) return undefined;
    const { readers } = canvasScreenOf(scene);
    readers.set(object, reader);
    return () => {
      readers.delete(object);
    };
  }, [scene, object, reader]);
}

/** Lists `object` as a BackBufferCopy of `rect`, while it is mounted. Null lists nothing. */
export function useBackBufferCopy(object: THREE.Object3D | null, rect: TargetRect | null): void {
  const scene = useThree((state) => state.scene);
  useLayoutEffect(() => {
    if (!object || !rect) return undefined;
    const { copies } = canvasScreenOf(scene);
    copies.set(object, rect);
    return () => {
      copies.delete(object);
    };
  }, [scene, object, rect]);
}

/** Loads the blur while a mounted draw needs blurred levels, then draws the canvas again. */
export function useBlurLoad(isNeeded: boolean): void {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (!isNeeded) return;
    // A failure leaves the levels unblurred, and the import logs it.
    loadGaussianBlur().then(
      () => invalidate(),
      () => undefined
    );
  }, [isNeeded, invalidate]);
}
