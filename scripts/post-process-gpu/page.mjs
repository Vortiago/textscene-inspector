import * as THREE from 'three';
import { PrepassBuffers } from '../../packages/textscene-core/src/shaders/pipeline/prepassBuffers.ts';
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
  const rows = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, depthBuffer: false });
  drawGlowLevel(renderer, {
    source: texture,
    dest: target,
    rows,
    strength: 0.8,
    firstPass,
  });
  const pixels = Array.from(pixelsOf(target, width, height));
  target.dispose();
  rows.dispose();
  texture.dispose();
  return { source: { ...source, pixels: Array.from(source.pixels) }, size, strength: 0.8, firstPass, pixels };
}

const ADAPTION = { minLuminance: 0.05, maxLuminance: 0.9, adjust: 0.3 };

/** Two auto exposure frames: the first sets the luminance outright, the second adapts it to a darker one. */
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
    reduceLuminance(renderer, texture, buffers, { ...ADAPTION, isSet });
    texture.dispose();
    return [...buffers.reduce.slice(0, -1).map(luminanceOf), luminanceOf(buffers.current)];
  });
  buffers.dispose();
  return {
    frames: frames.map(({ image, isSet }) => ({
      image: { ...image, pixels: Array.from(image.pixels) },
      isSet,
    })),
    adaption: ADAPTION,
    levels,
  };
}

// resolve.glsl:114-183
const RESOLVE_ROWS = [
  [
    [[4, 12], 0],
    [[12, 4], 1],
    [[8, 8], 0],
  ],
  [
    [[4, 8, 4, 8], 0],
    [[4, 8, 8, 8], 0],
    [[8, 4, 8, 8], 1],
    [[8, 8, 4, 8], 2],
    [[8, 8, 8, 4], 3],
  ],
  [
    [[4, 4, 4, 4, 4, 4, 4, 4], 0],
    [[4, 8, 8, 8, 8, 8, 8, 8], 4],
    [[8, 8, 8, 8, 4, 8, 8, 8], 0],
    [[8, 4, 8, 8, 2, 8, 8, 8], 1],
    [[8, 8, 4, 4, 8, 8, 8, 2], 2],
    [[8, 8, 8, 4, 2, 8, 8, 8], 3],
    [[2, 8, 8, 8, 4, 4, 4, 4], 4],
    [[2, 8, 8, 8, 8, 4, 8, 4], 5],
    [[2, 8, 8, 8, 8, 8, 4, 4], 6],
    [[2, 8, 4, 8, 8, 8, 8, 4], 7],
  ],
];

function resolveSamples(rows) {
  const samples = rows[0][0].length;
  const height = rows.length;
  const buffers = new PrepassBuffers({ width: 1, height, samples }, null);
  const gl = renderer.getContext();
  const normals = new Uint8Array(height * 4);
  const depths = new Float32Array(height * 4);
  try {
    renderer.state.buffers.depth.setMask(true);
    buffers.samplePrepasses.forEach((target, index) => {
      target.scissorTest = true;
      rows.forEach(([values], row) => {
        target.scissor.set(0, row, 1, 1);
        renderer.setRenderTarget(target);
        gl.clearBufferfv(
          gl.COLOR,
          0,
          [index + 1, row + 1, samples, 240 - index].map((n) => n / 255)
        );
        gl.clearBufferfv(gl.DEPTH, 0, [values[index] / 16]);
      });
    });
    buffers.resolve(renderer);
    gl.readPixels(0, 0, 1, height, gl.RGBA, gl.UNSIGNED_BYTE, normals);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0, 0, 1, height, gl.RGBA, gl.FLOAT, depths);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    return { rows, samples, normals: Array.from(normals), depths: Array.from(depths) };
  } finally {
    renderer.setRenderTarget(null);
    buffers.dispose();
  }
}

window.postProcessSamples = () => ({
  resolves: RESOLVE_ROWS.map(resolveSamples),
  glowFirst: glowSample(hdrImage(37, 23), [19, 12], FIRST_PASS),
  glowLater: glowSample(hdrImage(19, 12), [10, 6], undefined),
  luminance: luminanceSample(),
});
