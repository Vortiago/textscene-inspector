import {
  DataTexture,
  LinearSRGBColorSpace,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  UnsignedByteType,
  WebGLRenderer,
} from 'three';

const COUNTER = `#[compute]
#version 450
#include "step.glsl"
layout(local_size_x = 4) in;
layout(set = 0, binding = 0, std430) buffer Counts { uint values[]; } counts;
void main() { counts.values[gl_GlobalInvocationID.x] = counts.values[gl_GlobalInvocationID.x] * SCALE + STEP; }
`;

const SLOW = `#[compute]
#version 450
layout(local_size_x = 64) in;
layout(set = 0, binding = 0, std430) buffer Counts { uint values[]; } counts;
void main() {
  uint sum = 0u;
  for (uint i = 0u; i < 2000u; i++) sum += i ^ gl_GlobalInvocationID.x;
  counts.values[gl_GlobalInvocationID.x] = sum;
}
`;

const PULSE = `#[compute]
#version 450
layout(local_size_x = 4, local_size_y = 4) in;
layout(rgba8, set = 0, binding = 0) uniform restrict writeonly image2D colour;
layout(push_constant, std430) uniform Params { float time; float pad[3]; } params;
void main() {
  vec2 cell = vec2(gl_GlobalInvocationID.xy) / 4.0;
  imageStore(colour, ivec2(gl_GlobalInvocationID.xy), vec4(cell, fract(params.time), 1.0));
}
`;

const SIZE = 4;

const counterSource = (scale, step) => ({
  path: 'res://counter.glsl',
  text: COUNTER.replace('SCALE', `${scale}u`),
  readInclude: (path) => (path === 'res://step.glsl' ? `#define STEP ${step}u\n` : undefined),
});

const words = (values) => ({ set: 0, binding: 0, buffer: new Uint32Array(values).buffer });

const countsOf = (outcome) => Array.from(new Uint32Array(outcome.resources[0].buffer));

/** A dispatch of `groups` workgroups that binds `bindings` and leaves the rest as the session holds them. */
const dispatchOf = (groups, bindings = [], pushConstant) => ({
  groups: [groups, 1, 1],
  bindings,
  ...(pushConstant ? { pushConstant } : {}),
});

function expectEqual(failures, what, found, expected) {
  if (JSON.stringify(found) !== JSON.stringify(expected))
    failures.push(`${what}: expected ${JSON.stringify(expected)}, found ${JSON.stringify(found)}`);
}

/** Edits a source, an include, a buffer and a dispatch size between revisions of one session. */
async function editFailures({ ComputeSession, runner }) {
  const failures = [];
  const session = new ComputeSession(runner);
  const first = await session.run({
    source: counterSource(1, 1),
    dispatches: [dispatchOf(1, [words([0, 1, 2, 3])])],
  });
  expectEqual(failures, 'first revision', countsOf(first), [1, 2, 3, 4]);
  const include = await session.run({ source: counterSource(1, 10), dispatches: [dispatchOf(1)] });
  expectEqual(failures, 'include edit, buffer kept', countsOf(include), [11, 12, 13, 14]);
  const source = await session.run({ source: counterSource(2, 10), dispatches: [dispatchOf(1)] });
  expectEqual(failures, 'source edit', countsOf(source), [32, 34, 36, 38]);
  const resized = await session.run({
    source: counterSource(2, 10),
    dispatches: [dispatchOf(2, [words([1, 1, 1, 1, 1, 1, 1, 1])]), dispatchOf(2)],
  });
  expectEqual(failures, 'new buffer, two groups, two dispatches', countsOf(resized), Array(8).fill(34));
  session.release();
  return failures;
}

/** A newer revision stops a slow one, whose late answer neither resolves nor replaces the newer result. */
async function supersedeFailures({ ComputeSession, runner }) {
  const failures = [];
  const session = new ComputeSession(runner);
  const groups = 256;
  const slow = session.run({
    source: { path: 'res://slow.glsl', text: SLOW },
    dispatches: [dispatchOf(groups, [words(Array(groups * 64).fill(0))])],
  });
  const quick = session.run({
    source: counterSource(1, 5),
    dispatches: [dispatchOf(1, [words([0, 0, 0, 0])])],
  });
  expectEqual(failures, 'superseded revision', await slow, undefined);
  const newer = await quick;
  expectEqual(failures, 'newer revision', newer && countsOf(newer), [5, 5, 5, 5]);
  expectEqual(failures, 'latest after supersede', countsOf(session.latest), [5, 5, 5, 5]);
  session.release();
  return failures;
}

/** Draws each frame's compute image through three.js; the consumer owns the upload. */
function pulseConsumer(renderer) {
  const texture = new DataTexture(new Uint8Array(SIZE * SIZE * 4), SIZE, SIZE, RGBAFormat, UnsignedByteType);
  const material = new MeshBasicMaterial({ map: texture });
  const scene = new Scene();
  scene.add(new Mesh(new PlaneGeometry(2, 2), material));
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    draw(image) {
      texture.image.data.set(new Uint8Array(image.bytes));
      texture.needsUpdate = true;
      renderer.render(scene, camera);
    },
    pixelAt(x, y) {
      const gl = renderer.getContext();
      const pixel = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return Array.from(pixel);
    },
    dispose() {
      texture.dispose();
      material.dispose();
    },
  };
}

const timeConstant = (time) => new Float32Array([time, 0, 0, 0]).buffer;

/** Each frame dispatches with its time and draws that frame's image; the drawn texel is the computed one. */
async function rendererFailures({ ComputeSession, runner }) {
  const failures = [];
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const renderer = new WebGLRenderer({ canvas, preserveDrawingBuffer: true });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  const consumer = pulseConsumer(renderer);
  const session = new ComputeSession(runner);
  const image = {
    width: SIZE,
    height: SIZE,
    format: 'DATA_FORMAT_R8G8B8A8_UNORM',
    bytes: new ArrayBuffer(64),
  };
  for (const [frame, time] of [0.25, 0.5].entries()) {
    const outcome = await session.run({
      source: { path: 'res://pulse.glsl', text: PULSE },
      dispatches: [
        { groups: [1, 1, 1], bindings: [{ set: 0, binding: 0, image }], pushConstant: timeConstant(time) },
      ],
    });
    const written = outcome.resources[0].image;
    consumer.draw(written);
    const texel = Array.from(new Uint8Array(written.bytes, (1 * SIZE + 2) * 4, 4));
    expectEqual(failures, `frame ${frame}, drawn texel (2, 1)`, consumer.pixelAt(2, 1), texel);
    expectEqual(failures, `frame ${frame}, blue from time`, texel[2], Math.round(time * 255));
  }
  session.release();
  consumer.dispose();
  expectEqual(failures, 'textures left after release', renderer.info.memory.textures, 0);
  renderer.dispose();
  return failures;
}

/** The live scenarios over the packed package: edits, a superseded revision, and a three.js consumer. */
export async function liveFailures(api, createRunner) {
  const scenarios = [editFailures, supersedeFailures, rendererFailures];
  const failures = [];
  for (const scenario of scenarios) failures.push(...(await scenario({ ...api, runner: createRunner() })));
  return failures;
}
