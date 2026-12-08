/**
 * The browser side of the post-process gate: runs Godot's lowered glow and luminance passes on made-up
 * HDR images and reads every texel back, so the gate can compare them with Godot's arithmetic.
 */
import * as THREE from 'three';
import { installNodesHandler } from '../../packages/textscene-core/src/shaders/nodesHandler.ts';
import { drawGlowLevel } from '../../packages/textscene-core/src/shaders/effects/gaussianGlow.ts';
import {
  LuminanceBuffers,
  reduceLuminance,
} from '../../packages/textscene-core/src/shaders/effects/luminance.ts';

/* global window, document */
// `window` and `document` exist only in the browser that loads this page.

THREE.ColorManagement.enabled = false;
const renderer = new THREE.WebGLRenderer({ canvas: document.createElement('canvas') });
installNodesHandler(renderer, 'linear');

/** An HDR image `width` by `height` whose channels differ, with a few texels far over 1. */
function hdrImage(width, height) {
  const pixels = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const isSpot = (x * 7 + y * 13) % 29 === 0;
      pixels.set([isSpot ? 12 : x / width, isSpot ? 6 : y / height, ((x + y) % 5) / 4, 1], at);
    }
  return { width, height, pixels };
}

function textureOf({ width, height, pixels }) {
  const texture = new THREE.DataTexture(pixels, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** `image` as Godot reads a frame WebGL drew: a data texture stores its bottom row first, and Godot its top. */
function topFirst({ width, height, pixels }) {
  const rows = Array.from({ length: height }, (_, y) =>
    Array.from(pixels.slice(y * width * 4, (y + 1) * width * 4))
  );
  return { width, height, pixels: rows.reverse().flat() };
}

/** Every texel of `target`, the first row first. */
function pixelsOf(target, width = target.width, height = target.height) {
  const gl = renderer.getContext();
  const pixels = new Float32Array(width * height * 4);
  renderer.setRenderTarget(target);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, pixels);
  renderer.setRenderTarget(null);
  return pixels;
}

/** The red lane of each texel of a luminance target. */
const luminanceOf = (target) => Array.from(pixelsOf(target).filter((_, at) => at % 4 === 0));

const FIRST_PASS = { luminanceCap: 12, exposure: 1.5, bloom: 0.1, hdrBleedThreshold: 1, hdrBleedScale: 2 };

/** One glow level of `source`, `size` wide, as the lowered passes store it. */
function glowSample(source, size, firstPass) {
  const [width, height] = size;
  const texture = textureOf(source);
  const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, depthBuffer: false });
  // The first level blurs the drawn frame, and a later one the level before it, a target of the chain.
  const isTopFirst = firstPass === undefined;
  drawGlowLevel(renderer, {
    source: { texture, isTopFirst },
    dest: { target, size },
    strength: 0.8,
    firstPass,
  });
  const pixels = Array.from(pixelsOf(target, width, height));
  target.dispose();
  texture.dispose();
  const read = isTopFirst ? { ...source, pixels: Array.from(source.pixels) } : topFirst(source);
  return { source: read, size, strength: 0.8, firstPass, pixels };
}

const ADAPTION = { minLuminance: 0.05, maxLuminance: 0.9, adjust: 0.3 };

/**
 * Two frames of auto exposure: the first sets the luminance outright, the second adapts it towards a
 * darker image. Each frame keeps every level of the chain.
 */
function luminanceSample() {
  const frames = [
    { image: hdrImage(150, 100), isSet: true },
    {
      image: { ...hdrImage(150, 100), pixels: hdrImage(150, 100).pixels.map((value) => value * 0.25) },
      isSet: false,
    },
  ];
  const buffers = new LuminanceBuffers([150, 100]);
  const levels = frames.map(({ image, isSet }) => {
    const texture = textureOf(image);
    reduceLuminance(renderer, { texture, isTopFirst: false }, buffers, { ...ADAPTION, isSet });
    texture.dispose();
    return [...buffers.reduce.slice(0, -1).map(luminanceOf), luminanceOf(buffers.current)];
  });
  buffers.dispose();
  return {
    frames: frames.map(({ image, isSet }) => ({
      image: topFirst(image),
      isSet,
    })),
    adaption: ADAPTION,
    levels,
  };
}

window.postProcessSamples = () => ({
  glowFirst: glowSample(hdrImage(37, 23), [19, 12], FIRST_PASS),
  glowLater: glowSample(hdrImage(19, 12), [10, 6], undefined),
  luminance: luminanceSample(),
});
