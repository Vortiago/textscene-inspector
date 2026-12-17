/** The size and the exact RGBA8 bytes of a decoded texture image. */

import * as THREE from 'three';
import { channelToByte } from '../../../utils/colorSpace';
import { imageSize, type ImageSize } from './imageSize';
import { scratchCanvas } from '../../../utils/scratchCanvas';

export { imageSize, type ImageSize } from './imageSize';

/**
 * RGBA8 pixels of an image, in its own row order: top row first for a decoded image, and bottom
 * row first for a typed-array `DataTexture` that uploads without `flipY` (`utils/reversedRows.ts`).
 */
export interface ImagePixels extends ImageSize {
  data: Uint8Array | Uint8ClampedArray;
}

/**
 * Reads the RGBA8 bytes of a texture image: `image.data` for a `DataTexture`, else a WebGL2
 * readback of the decoded image. `undefined` means no pixels were readable. A half-float
 * `DataTexture` (`colourDataTexture`) reads as its values clamped to bytes.
 */
export function readImagePixels(image: unknown): ImagePixels | undefined {
  const raw = (image as { data?: Uint8Array | Uint8ClampedArray | Uint16Array } | null)?.data;
  if (raw) {
    const size = imageSize(image);
    if (!size) return undefined;
    return { data: raw instanceof Uint16Array ? halfFloatsToBytes(raw) : raw, ...size };
  }
  const gl = readbackContext();
  return gl ? readPixelsThroughGl(gl, image) : undefined;
}

/** The largest side a decoded image can have for `readImagePixels`, undefined where no context exists. */
export function readbackSizeLimit(): number | undefined {
  const gl = readbackContext();
  return gl ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) : undefined;
}

/** The target's stored RGBA8 bytes, bottom row first. An sRGB target gives its encoded bytes. */
export function readRenderTargetPixels(
  renderer: THREE.WebGLRenderer,
  target: THREE.WebGLRenderTarget
): ImagePixels {
  const { width, height } = target;
  const data = new Uint8Array(width * height * 4);
  renderer.readRenderTargetPixels(target, 0, 0, width, height, data);
  return { data, width, height };
}

/**
 * Written only by `readbackContext`. One context serves every readback. A lost one, or a
 * `getContext` that failed, is retried on the next read, since a browser refuses a context
 * only while it is at its limit.
 */
let sharedReadbackContext: WebGL2RenderingContext | null = null;

function readbackContext(): WebGL2RenderingContext | null {
  if (sharedReadbackContext && !sharedReadbackContext.isContextLost()) return sharedReadbackContext;
  sharedReadbackContext =
    (scratchCanvas(1, 1)?.getContext('webgl2') as WebGL2RenderingContext | null) ?? null;
  return sharedReadbackContext;
}

/**
 * Uploads a decoded image to `gl` and reads its bytes back unpremultiplied and unconverted, top row
 * first, the bytes Godot's importer holds. WebGL, not a 2D canvas: the canvas stores premultiplied
 * alpha, which loses RGB at low alpha and all of it at alpha 0. `undefined`, never a throw, when
 * the image has no size or the context cannot hold it.
 */
function readPixelsThroughGl(gl: WebGL2RenderingContext, image: unknown): ImagePixels | undefined {
  const size = imageSize(image);
  if (!size) return undefined;
  clearErrors(gl);
  const texture = gl.createTexture();
  const framebuffer = gl.createFramebuffer();
  try {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image as TexImageSource);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return undefined;
    const data = new Uint8Array(size.width * size.height * 4);
    gl.readPixels(0, 0, size.width, size.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    if (gl.getError() !== gl.NO_ERROR) return undefined;
    return { data, ...size };
  } catch {
    // A cross-origin image throws on upload. Textures arrive as blob URLs of bytes the host
    // fetched, so a throw is not expected, but a caller degrades rather than breaks.
    return undefined;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // eslint-disable-next-line no-restricted-syntax -- made in this call, which no restore splits
    gl.deleteFramebuffer(framebuffer);
    // eslint-disable-next-line no-restricted-syntax -- made in this call, which no restore splits
    gl.deleteTexture(texture);
  }
}

/**
 * WebGL keeps at most one flag per error code, so this many reads clear every flag. The context
 * is shared, so an error an earlier read left behind would otherwise fail the next one.
 */
const MAX_ERROR_FLAGS = 8;

function clearErrors(gl: WebGL2RenderingContext): void {
  for (let i = 0; i < MAX_ERROR_FLAGS && gl.getError() !== gl.NO_ERROR; i++);
}

function halfFloatsToBytes(halves: Uint16Array): Uint8Array {
  const bytes = new Uint8Array(halves.length);
  for (let i = 0; i < halves.length; i++) bytes[i] = channelToByte(THREE.DataUtils.fromHalfFloat(halves[i]!));
  return bytes;
}
