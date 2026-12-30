import * as THREE from 'three';
import { drawDepthCopy } from '../effects/imageCopy.js';
import { drawOffscreen } from '../pipeline/drawOffscreen.js';
import { blit, framebufferOf } from '../pipeline/frameBlit.js';
import { bufferDepthFormat, bufferDepthPixelFormat, bufferDepthType } from '../pipeline/frameDepthFormat.js';

// A short ramp near the far plane distinguishes a single depth step even after conversion to float32.
const LEFT_Z = 0.905;
const RIGHT_Z = 0.985;
const WIDTH = 16;
const HEIGHT = 8;
const STRIDE = WIDTH * 4;

export class DepthResolveProbe {
  private readonly depth = new Map<number, boolean>();
  private readonly depthStencil = new Map<number, boolean>();
  private readonly viewport = new THREE.Vector4();

  /** @perFrame */
  allows(renderer: THREE.WebGLRenderer): boolean {
    const frame = renderer.getRenderTarget();
    if (
      !frame ||
      renderer.getActiveMipmapLevel() !== 0 ||
      !renderer.getCurrentViewport(this.viewport).equals(frame.viewport)
    )
      return false;
    const { depthTexture, samples, stencilBuffer } = frame;
    if (
      depthTexture &&
      (depthTexture.format !== bufferDepthPixelFormat(stencilBuffer) ||
        depthTexture.type !== bufferDepthType(stencilBuffer))
    )
      return false;
    if (samples === 0) return true;
    const known = stencilBuffer ? this.depthStencil : this.depth;
    const stored = known.get(samples);
    if (stored !== undefined) return stored;
    const matches = DepthResolveProbe.matches(resolvedDepthRows(renderer, frame));
    known.set(samples, matches);
    return matches;
  }

  // A flat clear can agree on a GPU that rounds a partial resolve of a drawn slope differently.
  static matches(pixels: Float32Array): boolean {
    if (pixels.length !== STRIDE * 2) return false;
    let previous = (1 + LEFT_Z) / 2;
    for (let offset = 0; offset < STRIDE; offset += 4) {
      const depth = pixels[offset]!;
      if (!(depth > previous && depth < (1 + RIGHT_Z) / 2 && depth === pixels[offset + STRIDE])) return false;
      previous = depth;
    }
    return true;
  }
}

// A single readback compares the full resolve with a partial overwrite on the same slope.
/** @notPerFrame once per depth format and sample count on a WebGL context */
function resolvedDepthRows(renderer: THREE.WebGLRenderer, frame: THREE.WebGLRenderTarget): Float32Array {
  const { samples, stencilBuffer } = frame;
  const source = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, {
    samples,
    stencilBuffer,
    type: frame.texture.type,
    resolveDepthBuffer: false,
    resolveStencilBuffer: false,
  });
  const depth = Object.assign(new THREE.DepthTexture(WIDTH, HEIGHT), bufferDepthFormat(stencilBuffer));
  const copy = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { depthTexture: depth });
  const values = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.FloatType, depthBuffer: false });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, LEFT_Z, 3, -1, RIGHT_Z, -1, 3, LEFT_Z], 3)
  );
  const material = new THREE.MeshBasicMaterial({ depthFunc: THREE.AlwaysDepth });
  const mesh = new THREE.Mesh(geometry, material);
  const top = [new THREE.Box2(new THREE.Vector2(0, HEIGHT / 2), new THREE.Vector2(WIDTH, HEIGHT))];
  const pixels = new Float32Array(STRIDE * 2);
  mesh.onAfterRender = () => {
    const framebuffer = framebufferOf(renderer, source);
    const mask = renderer.getContext().DEPTH_BUFFER_BIT;
    blit(renderer, framebuffer, copy, mask);
    blit(renderer, framebuffer, copy, mask, top);
    renderer.setRenderTarget(source);
  };
  try {
    drawOffscreen(renderer, () => {
      renderer.setRenderTarget(source);
      const scene = new THREE.Scene().add(mesh);
      const camera = new THREE.Camera();
      // ANGLE can resolve both ways alike on the first use of a texture.
      renderer.render(scene, camera);
      renderer.render(scene, camera);
      drawDepthCopy(renderer, depth, values);
      renderer.readRenderTargetPixels(values, 0, HEIGHT / 2 - 1, WIDTH, 2, pixels);
    });
    return pixels;
  } finally {
    material.dispose();
    geometry.dispose();
    values.dispose();
    copy.dispose();
    source.dispose();
  }
}
