/**
 * The two views a sub-viewport pass publishes of its target, as Godot's `R8G8B8A8_UNORM` storage
 * with an `R8G8B8A8_SRGB` view. The target serves the view its storage is, and a copy serves the
 * other (a canvas target is the plain view, a 3D target the decoding view). An HDR target's sRGB
 * view is its own half-float format (`texture_storage.cpp:4541-4547`), so it serves both.
 */
import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { TargetView } from '../contexts/ViewportTextureContext.js';
import { holdsSrgbBytes } from '../srgbByteTextures.js';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen.js';
import { copyTexels, WHOLE_TEXELS, type TexelTransfer } from '../texelCopy.js';
import {
  hasHeldCopies,
  hasLiveCopies,
  noteLiveTargetDrawn,
  publishLiveTargets,
  refillLiveCopies,
} from '../liveTargets';
import { holdUntilReleased, isHeld, useDisposeOnRelease } from '../useDisposeOnRelease';
import { copySampling } from '../../resources/textures/copySampling.js';
import { createCopyTarget, storeSrgbBytes } from '../offscreen/targets.js';

/** A view as its pass holds it: `fill` runs after each render of the pass, inside one offscreen draw. */
interface PassView extends TargetView {
  /** Whether `fill` has a copy to refresh: one a consumer holds. */
  isFilled(): boolean;
  fill(): void;
  dispose(): void;
}

/** Both views of a target, filled and disposed together. */
interface PassTargetViews {
  plain: PassView;
  decoding: PassView;
  /** The distinct textures of the two views: one for a target that serves both. */
  textures: readonly THREE.Texture[];
  /** Whether a consumer samples either view now. */
  isSampled(): boolean;
  /** Runs after each render of the pass: counts a draw of both views, then fills each reader's copy. */
  fill(): void;
  dispose(): void;
}

/** The views of `target`, live while it is mounted and disposed with it. `isTransparent` is `transparent_bg`. */
export function useTargetViews(target: THREE.WebGLRenderTarget, isTransparent: boolean): PassTargetViews {
  const gl = useThree((state) => state.gl);
  const views = useMemo(() => {
    const holdsBytes = holdsSrgbBytes(target.texture);
    const storageIsDecodingView = !holdsBytes || target.texture.type === THREE.HalfFloatType;
    const samplers = { count: 0 };
    const plain = new CountingView(
      holdsBytes ? new OwnStorageView(target.texture) : plainCopy(gl, target),
      samplers
    );
    const decoding = new CountingView(
      storageIsDecodingView ? new OwnStorageView(target.texture) : decodingCopy(gl, target),
      samplers
    );
    return new TargetViews(plain, decoding, samplers, gl);
  }, [gl, target]);
  useDisposeOnRelease(views);
  useEffect(() => publishLiveTargets(views.textures, gl, isTransparent), [views, gl, isTransparent]);
  return views;
}

/** Both views of one target. */
class TargetViews implements PassTargetViews {
  readonly textures: readonly THREE.Texture[];

  constructor(
    readonly plain: PassView,
    readonly decoding: PassView,
    private readonly samplers: { count: number },
    private readonly gl: THREE.WebGLRenderer
  ) {
    // Once each: an HDR target serves both views from one texture, which a pass draws once.
    this.textures = [...new Set([plain.texture, decoding.texture])];
  }

  // A field, not a method: the pass gate holds it apart from the views.
  readonly isSampled = (): boolean => this.samplers.count > 0 || this.textures.some(hasHeldCopies);

  /**
   * One save and restore of the renderer for the views and every copy a reader holds, and none for
   * a pass with nothing to fill.
   * @perFrame
   */
  fill(): void {
    for (let index = 0; index < this.textures.length; index++) noteLiveTargetDrawn(this.textures[index]!);
    if (!this.plain.isFilled() && !this.decoding.isFilled() && !this.hasLiveCopies()) return;
    drawOffscreen(this.gl, this.refill);
  }

  dispose(): void {
    this.plain.dispose();
    this.decoding.dispose();
  }

  /** @perFrame */
  private hasLiveCopies(): boolean {
    for (let index = 0; index < this.textures.length; index++) {
      if (hasLiveCopies(this.textures[index]!)) return true;
    }
    return false;
  }

  /** @perFrame */
  private readonly refill = (): void => {
    this.plain.fill();
    this.decoding.fill();
    for (let index = 0; index < this.textures.length; index++)
      refillLiveCopies(this.textures[index]!, this.gl);
  };
}

/**
 * `view` that counts the consumers holding it into `samplers`. Godot marks a target used when a
 * consumer samples it (`texture_storage.cpp:728`), and a held view is that consumer.
 */
class CountingView implements PassView {
  readonly texture: THREE.Texture;

  constructor(
    private readonly view: PassView,
    private readonly samplers: { count: number }
  ) {
    this.texture = view.texture;
  }

  retain(): () => void {
    this.samplers.count++;
    const release = this.view.retain();
    let isReleased = false;
    return () => {
      if (isReleased) return;
      isReleased = true;
      this.samplers.count--;
      release();
    };
  }

  isFilled(): boolean {
    return this.view.isFilled();
  }

  /** @perFrame */
  fill(): void {
    this.view.fill();
  }

  dispose(): void {
    this.view.dispose();
  }
}

const releaseNothing = (): void => {};

/** The view of a target whose storage is that view already, so it needs no copy. */
class OwnStorageView implements PassView {
  constructor(readonly texture: THREE.Texture) {}

  retain(): () => void {
    return releaseNothing;
  }

  isFilled(): boolean {
    return false;
  }

  /** @perFrame */
  fill(): void {}

  dispose(): void {}
}

/**
 * A view that is a copy of the target, which `fill` refreshes while a consumer retains it. WebGL2
 * has no texture views, so the copy stands in for the view the target's storage is not.
 */
class ViewCopy implements PassView {
  readonly texture: THREE.Texture;
  private readonly copy: THREE.WebGLRenderTarget;

  constructor(
    private readonly gl: THREE.WebGLRenderer,
    private readonly source: THREE.WebGLRenderTarget,
    private readonly transfer: TexelTransfer
  ) {
    this.copy = createCopyTarget(source.width, source.height);
    copySampling(this.copy.texture, source.texture);
    this.texture = this.copy.texture;
  }

  /** The copy fills while a consumer holds it, and frees its storage once none does. */
  retain(): () => void {
    return holdUntilReleased(this);
  }

  isFilled(): boolean {
    return isHeld(this);
  }

  /**
   * Refreshes the copy while a consumer holds it. The caller draws offscreen.
   * @perFrame
   */
  fill(): void {
    if (this.isFilled()) copyTexels(this.gl, this.source.texture, this.copy, WHOLE_TEXELS, this.transfer);
  }

  dispose(): void {
    this.copy.dispose();
  }
}

/**
 * The copy a canvas-content target serves as its decoding view: the decode of each byte, which the
 * SRGB8_ALPHA8 storage encodes back to the same byte.
 */
function decodingCopy(gl: THREE.WebGLRenderer, plain: THREE.WebGLRenderTarget): PassView {
  const view = new ViewCopy(gl, plain, 'decode');
  view.texture.name = `${plain.texture.name}::decoding`;
  view.texture.colorSpace = THREE.SRGBColorSpace;
  view.texture.internalFormat = 'SRGB8_ALPHA8';
  return view;
}

/**
 * The copy a 3D-content target serves as its plain view, which a canvas consumer filters raw: the
 * encode of each decoded texel, which is the stored byte again.
 */
function plainCopy(gl: THREE.WebGLRenderer, decoding: THREE.WebGLRenderTarget): PassView {
  const view = new ViewCopy(gl, decoding, 'encode');
  view.texture.name = `${decoding.texture.name}::plain`;
  storeSrgbBytes(view.texture);
  return view;
}
