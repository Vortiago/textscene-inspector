/**
 * A fake WebGL 2 context for the hooks that read the device: the MSAA hooks read the sample counts
 * it lists per renderbuffer format.
 */

import * as THREE from 'three';

// WebGL 2 renderbuffer internal formats.
export const RGBA8 = 0x8058;
export const SRGB8_ALPHA8 = 0x8c43;
export const RG16F = 0x822f;
export const DEPTH_COMPONENT16 = 0x81a5;
export const RGBA16F = 0x881a;
export const DEPTH_COMPONENT24 = 0x81a6;
export const DEPTH24_STENCIL8 = 0x88f0;

export interface FakeContextOptions {
  /** The sample counts listed per format. A format with no entry lists none. */
  counts?: Record<number, number[]>;
  /** Collects each format a caller queries, in order. */
  queries?: number[];
  /** Lost while `current` is true, when every query answers null. */
  lost?: { current: boolean };
}

export function fakeWebGL2Context({
  counts = {},
  queries = [],
  lost = { current: false },
}: FakeContextOptions = {}): object {
  return {
    RENDERBUFFER: 0x8d41,
    SAMPLES: 0x80a9,
    RGBA8,
    SRGB8_ALPHA8,
    RGBA16F,
    RG16F,
    DEPTH_COMPONENT16,
    DEPTH_COMPONENT24,
    DEPTH24_STENCIL8,
    getContextAttributes: () => ({}),
    isContextLost: () => lost.current,
    getInternalformatParameter: (_target: number, format: number) => {
      queries.push(format);
      return lost.current ? null : Int32Array.from(counts[format] ?? []);
    },
  };
}

/** A device that offers four samples for the world buffer's colour and depth formats. */
export function fourSampleWorldContext(): object {
  return fakeWebGL2Context({ counts: { [RGBA16F]: [4], [DEPTH24_STENCIL8]: [4] } });
}

/** The canvas mock reports no `MAX_TEXTURE_SIZE`; a compute dispatch sizes its tiles against a real one. */
const DEVICE_TEXTURE_SIDE = 4096;

/** A test-renderer `gl` factory whose renderer answers `context`, or its own when null. */
export function rendererOver(context: object | null) {
  return (defaults: THREE.WebGLRendererParameters): THREE.WebGLRenderer => {
    const gl = new THREE.WebGLRenderer(defaults);
    // Three allocates SubViewport textures on the original canvas context. The test canvas lacks this format.
    const canvas = gl.getContext();
    if (!('SRGB8_ALPHA8' in canvas)) Object.assign(canvas, { SRGB8_ALPHA8 });
    if (context) gl.getContext = () => context as WebGL2RenderingContext;
    gl.capabilities.maxTextureSize ||= DEVICE_TEXTURE_SIDE;
    return gl;
  };
}
