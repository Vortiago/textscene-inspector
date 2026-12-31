import * as THREE from 'three';
import {
  environmentToneMap,
  installGodotShading,
  PostProcess,
  renderInGodotRows,
  ToneMapper,
} from '@textscene/three-godot-shaders';

/** The pixels of `scene` from `camera` at `width` by `height`, in a target of `colorSpace` and `samples`. */
export function framePixels(
  renderer,
  scene,
  camera,
  { width, height, colorSpace = THREE.NoColorSpace, samples = 0, sharedDepth = false }
) {
  const target = new THREE.WebGLRenderTarget(width, height, { samples, stencilBuffer: true });
  if (sharedDepth) {
    target.depthTexture = new THREE.DepthTexture(width, height, THREE.FloatType);
    target.depthTexture.format = THREE.DepthStencilFormat;
  }
  target.texture.colorSpace = colorSpace;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  const pixels = withOpaqueAlpha(topRowFirst(targetBytes(renderer, target), width, height));
  if (sharedDepth) checkCroppedFrame(renderer, scene, camera, target, pixels);
  target.dispose();
  return pixels;
}

// The host sets its first scissor before installing the package. Two halves must match one full frame.
function checkCroppedFrame(source, scene, camera, full, expected) {
  const { width, height } = full;
  const target = full.clone();
  const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas') });
  const gl = renderer.getContext();
  try {
    renderer.setClearColor(source.getClearColor(new THREE.Color()), source.getClearAlpha());
    renderer.setRenderTarget(target);
    renderer.setScissor(0, 0, width / 2, height);
    renderer.setScissorTest(true);
    installGodotShading(renderer);
    renderer.render(scene, camera);
    const crop = gl.getParameter(gl.SCISSOR_BOX);
    if (!gl.isEnabled(gl.SCISSOR_TEST) || crop[0] !== 0 || crop[2] !== width / 2)
      throw new Error('The prepass lost the first half of the host scissor');
    renderer.setScissor(width / 2, 0, width / 2, height);
    renderer.render(scene, camera);
    const result = withOpaqueAlpha(topRowFirst(targetBytes(renderer, target), width, height));
    if (result.some((value, i) => value !== expected[i]))
      throw new Error('The two scissored draws differ from one full draw');
  } finally {
    target.dispose();
    renderer.dispose();
  }
}

// The post process starts outside renderer.render, so it can run while three skips a lost context.
export async function checkFirstFrameRestore() {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas });
  const gl = renderer.getContext();
  const loss = gl.getExtension('WEBGL_lose_context');
  const post = new PostProcess();
  const texture = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
  texture.needsUpdate = true;
  const settings = {
    ...environmentToneMap({ mode: ToneMapper.LINEAR, exposure: 1, white: 1, agxContrast: 1.25 }),
    usesFxaa: false,
    usesDebanding: false,
    keepsAlpha: false,
  };
  const draw = () => post.render(renderer, { width: 1, height: 1, texture }, null, settings, 0);
  const waitFor = (event) =>
    new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`No ${event} for the first draw`)), 30000);
      canvas.addEventListener(
        event,
        (change) => {
          clearTimeout(timeout);
          if (event === 'webglcontextlost' && !change.defaultPrevented)
            return reject(new Error('The host did not keep its WebGL context'));
          // Chromium accepts a restore after the cancellation of the loss event takes effect.
          setTimeout(resolve, 0);
        },
        { once: true }
      );
    });
  try {
    installGodotShading(renderer);
    if (!loss) throw new Error('First frame check needs WEBGL_lose_context');
    const lost = waitFor('webglcontextlost');
    loss.loseContext();
    await lost;
    draw();
    const restored = waitFor('webglcontextrestored');
    loss.restoreContext();
    await restored;
    renderer.setSize(1, 1, false);
    draw();
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    if (pixel[0] !== 255 || pixel[1] !== 0 || pixel[2] !== 0 || pixel[3] !== 255)
      throw new Error(`Expected opaque red on the first restored draw, got ${pixel}`);
  } finally {
    texture.dispose();
    post.dispose();
    renderer.dispose();
  }
}

/** The pixels of `scene` through Godot's tone map `toneMap` (`renderer_scene_render_rd.cpp:549-805`). */
export function toneMappedPixels(renderer, scene, camera, { width, height, toneMap, samples }) {
  const frame = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    stencilBuffer: true,
    samples,
  });
  renderer.setRenderTarget(frame);
  renderInGodotRows(renderer, scene, camera);
  const output = new THREE.WebGLRenderTarget(width, height);
  output.texture.colorSpace = THREE.SRGBColorSpace;
  output.texture.internalFormat = 'SRGB8_ALPHA8';
  const postProcess = new PostProcess();
  const settings = { ...toneMap, usesFxaa: false, usesDebanding: false, keepsAlpha: false };
  postProcess.render(renderer, frame, output, settings, 0);
  const pixels = withOpaqueAlpha(topRowFirst(targetBytes(renderer, output), width, height));
  postProcess.dispose();
  frame.dispose();
  output.dispose();
  return pixels;
}

/** The bytes of an RGBA8 `target`, in GL's row order. */
function targetBytes(renderer, target) {
  const { width, height } = target;
  const bytes = new Uint8Array(width * height * 4);
  renderer.readRenderTargetPixels(target, 0, 0, width, height, bytes);
  renderer.setRenderTarget(null);
  return bytes;
}

/** A half float target, as with `use_hdr_2d`, read to bytes with truncation (`image.cpp:3577`). */
export function linearFramePixels(renderer, scene, camera, { width, height }) {
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    stencilBuffer: true,
  });
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  const halves = new Uint16Array(width * height * 4);
  renderer.readRenderTargetPixels(target, 0, 0, width, height, halves);
  renderer.setRenderTarget(null);
  target.dispose();
  const pixels = Uint8Array.from(halves, (half) =>
    Math.trunc(THREE.MathUtils.clamp(THREE.DataUtils.fromHalfFloat(half) * 255, 0, 255))
  );
  return withOpaqueAlpha(topRowFirst(pixels, width, height));
}

/** An opaque viewport's image is RGB8, so its alpha reads as 1 (`texture_storage.cpp:3574`). */
function withOpaqueAlpha(pixels) {
  for (let alpha = 3; alpha < pixels.length; alpha += 4) pixels[alpha] = 255;
  return pixels;
}

/** GL reads the bottom row first, and Godot's image holds the top row first. */
function topRowFirst(pixels, width, height) {
  const rowBytes = width * 4;
  const flipped = new Uint8Array(pixels.length);
  for (let row = 0; row < height; row += 1) {
    flipped.set(pixels.subarray(row * rowBytes, (row + 1) * rowBytes), (height - 1 - row) * rowBytes);
  }
  return flipped;
}
