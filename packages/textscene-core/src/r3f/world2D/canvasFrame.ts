/**
 * The frame a 2D canvas draws through, the root's or a sub-viewport's. The camera maps the canvas
 * top to GL row 0 (`world2DCamera.ts`), so the frame holds it upside down and copies it, rows
 * reversed, to the target bound before it. It is multisampled when `msaa_2d` is on: Godot draws
 * into a buffer at the mode's sample count (`texture_storage.cpp:3604-3613`), which a drawing buffer cannot.
 */

import * as THREE from 'three';
import { copyTexels, reversedTexelRows, type TexelPlacement, type TexelTransfer } from '../texelCopy';
import { takeOutputLikeDrawingBuffer } from '../outputTarget';
import { withFrameStep } from '../frameProfile/frameProfile';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen';
import { renderTargetSize } from '../renderTargetSize';
import type { CanvasColorSpace } from '../canvasColorSpace';
import { writeVertexGrid } from '../vertexSnap';
import { drawCanvasGroups } from '../canvasGroup/canvasGroupPass';

/**
 * Copies `frame` to the target, each texel to the pixel under it from the frame's row
 * `height - 1 - y`, so the copy neither filters nor converts and the drawing buffer's row 0 is the
 * canvas bottom again.
 * @perFrame
 */
function copyToTarget(
  gl: THREE.WebGLRenderer,
  frame: CanvasFrame,
  target: THREE.WebGLRenderTarget | null,
  transfer: TexelTransfer
): void {
  const copy = keptCopy;
  copy.gl = gl;
  copy.frame = frame;
  copy.target = target;
  copy.transfer = transfer;
  withFrameStep(gl, 'Canvas copy', copyFrame, copy);
}

/** What `copyFrame` reads. */
interface FrameCopy {
  gl: THREE.WebGLRenderer;
  frame: CanvasFrame;
  target: THREE.WebGLRenderTarget | null;
  transfer: TexelTransfer;
}

/** Written only by `copyToTarget`, just before the copy reads it: a copy never nests. */
const keptCopy = {} as FrameCopy;

/** @perFrame */
function copyFrame({ gl, frame, target, transfer }: FrameCopy): void {
  copyTexels(gl, frame.texture, target, frame.rowsReversed(), transfer);
}

/** @perFrame */
function renderScene(gl: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera): void {
  gl.render(scene, camera);
}

/**
 * In an sRGB canvas, RGBA8 storage under an sRGB tag. Taking output like the drawing buffer, three
 * encodes each fragment to the tag's space (r187 `WebGLPrograms.js:217`), so the frame holds what the
 * drawing buffer would hold and items blend in the same space. The default sRGB format,
 * SRGB8_ALPHA8, would blend in linear. In a linear canvas, RGBA16F under a linear tag, so three
 * writes each fragment as it is and items blend linear values, those above 1 included.
 */
class CanvasFrame extends THREE.WebGLRenderTarget {
  private readonly outputSize = new THREE.Vector2();
  private placement: TexelPlacement = reversedTexelRows(1);

  constructor(space: CanvasColorSpace) {
    super(1, 1, {
      depthBuffer: false,
      stencilBuffer: false,
      type: space.isLinear ? THREE.HalfFloatType : THREE.UnsignedByteType,
    });
    this.texture.colorSpace = space.isLinear ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace;
    this.texture.internalFormat = space.isLinear ? 'RGBA16F' : 'RGBA8';
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.name = 'Canvas2D::frame';
    takeOutputLikeDrawingBuffer(this);
  }

  /**
   * Draws `scene` into the frame and copies the result, rows reversed, to the target bound before.
   * Each CanvasGroup's buffer draws first, at the frame's size. The frame clears itself where the
   * render will not: a render clears only while the renderer's `autoClear` is on, which a caller
   * may turn off. A target of SRGB8_ALPHA8 storage takes the `decode` transfer, so its hardware
   * encode writes the frame's bytes back unchanged.
   * @perFrame
   */
  render(
    gl: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    transfer: TexelTransfer = 'none'
  ): void {
    const previous = gl.getRenderTarget();
    this.sizeLikeOutput(gl);
    try {
      gl.setRenderTarget(this);
      if (!gl.autoClear) gl.clear(true, true, true);
      // The buffers of the groups are as large as the frame, so one grid serves every draw of it.
      writeVertexGrid(gl, camera);
      drawCanvasGroups(gl, scene, camera, this, renderScene);
    } catch (error) {
      // Only on a throw: the copy into `previous` binds it, and a restore first binds it twice.
      gl.setRenderTarget(previous);
      throw error;
    }
    copyToTarget(gl, this, previous, transfer);
  }

  /** Draws `scene` as a render that clears, or over the target's bytes as one that does not. */
  draw(
    gl: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    clears: boolean,
    transfer: TexelTransfer = 'none'
  ): void {
    if (clears) this.render(gl, scene, camera, transfer);
    else this.renderOverTarget(gl, scene, camera, transfer);
  }

  /** Draws `scene` over the target's texels, in the frame's space (renderer_canvas_render_rd.cpp:2276). */
  private renderOverTarget(
    gl: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    transfer: TexelTransfer
  ): void {
    const target = gl.getRenderTarget();
    this.sizeLikeOutput(gl);
    if (target) drawOffscreen(gl, () => copyTexels(gl, target.texture, this, this.rowsReversed()));
    const clearsColor = gl.autoClearColor;
    gl.autoClearColor = false;
    try {
      this.render(gl, scene, camera, transfer);
    } finally {
      gl.autoClearColor = clearsColor;
    }
  }

  /** The copy neither scales nor filters, so the frame is as large as the output it copies to. */
  private sizeLikeOutput(gl: THREE.WebGLRenderer): void {
    renderTargetSize(gl, this.outputSize);
    if (this.width !== this.outputSize.x || this.height !== this.outputSize.y) {
      this.setSize(this.outputSize.x, this.outputSize.y);
    }
  }

  /** Each row of the frame from its mirror row, made again only when the frame changes size. */
  rowsReversed(): TexelPlacement {
    if (this.placement.offsetY !== this.height - 1) this.placement = reversedTexelRows(this.height);
    return this.placement;
  }
}

/** The frame of a canvas drawn in `space`, the factory `useMultisampledTarget` takes. */
export const createCanvasFrame = (space: CanvasColorSpace) => new CanvasFrame(space);
