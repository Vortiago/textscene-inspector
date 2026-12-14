import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { CANVAS_CAPTURE } from '../visual/preview/appContract.mjs';
import { batchTimes } from './batchTimes.mjs';
import { canvasLayout, canvasSpans } from './canvasLayout.mjs';
import { canvasShadows } from './canvasShadows.mjs';
import { allocationRows, allocationSites } from './heapProfile.mjs';

const phases = 8;
const samplingInterval = 2048;
const white = { r: 1, g: 1, b: 1, a: 1 };
const axes = [1, 0, 0, 0, 0, 1, 0, 0];
const shape = {
  primitive: 'triangles',
  indices: [0, 1, 2],
  points: [
    { x: -1, y: 0 },
    { x: 7, y: 0 },
    { x: 0, y: 4 },
  ],
  colors: [],
  uvs: [],
};

export function canvasOptions(args) {
  const { values } = parseArgs({
    args,
    options: {
      source: { type: 'string' },
      out: { type: 'string' },
      allocations: { type: 'boolean', default: false },
      samples: { type: 'string', default: '80' },
      case: { type: 'string', multiple: true },
    },
  });
  const samples = Number(values.samples);
  if (!Number.isSafeInteger(samples) || samples < phases)
    throw new Error('Expected at least ' + phases + ' samples, so each phase is observed');
  const { case: selected, ...options } = values;
  if (!selected) return { ...options, samples };
  for (const key of selected) {
    if (!Object.hasOwn(cases, key))
      throw new Error(`Unknown canvas case "${key}". Choose from ${Object.keys(cases).join(', ')}`);
  }
  const workloads = Object.keys(cases)
    .filter((key) => selected.includes(key))
    .map((key) => cases[key]);
  return { ...options, samples, workloads };
}

function sprite(i, phase) {
  const id = i + phase;
  return {
    kind: 'rect',
    region: {
      rect: { x: (i % 32) * 9 + phase, y: Math.floor(i / 32) * 6, w: id & 1 ? -8 : 8, h: id & 2 ? -4 : 4 },
      source: { x: phase * 8, y: (i % 8) * 4, w: id & 2 ? -8 : 8, h: id & 4 ? -4 : 4 },
      clipUv: Boolean(id & 1),
      transpose: Boolean(id & 4),
    },
    modulate: { r: (phase + 1) / phases, g: 0.5, b: 1, a: 1 },
  };
}

export function canvasCommands({ rects, groups }, phase, canvasInstances) {
  const commands = [];
  for (let group = 0; group < Math.max(1, groups); group++) {
    for (let i = 0; i < rects; i++) commands.push(sprite(group * rects + i, phase));
    if (groups) {
      const instances = canvasInstances(
        Array.from({ length: 8 }, (_, i) => {
          const transform = axes.slice();
          transform[3] = group * 3 + i;
          transform[7] = phase - i;
          return { transform };
        })
      );
      commands.push({ kind: 'multimesh', arrays: shape, instances });
      commands.push({ kind: 'mesh', arrays: shape });
    }
  }
  return commands;
}

const cases = {
  rect: { name: 'one moving rect', rects: 1, groups: 0, updates: 256 },
  group: { name: 'refit a canvas group', rects: 1, groups: 0, updates: 256, fit: true },
  resize: { name: 'rebind a resized texture', rects: 1, groups: 0, updates: 256, rebind: true },
  atlas: { name: 'animated atlas', rects: 1024, groups: 0, updates: 1 },
  mixed: { name: 'rects, meshes and MultiMeshes', rects: 4, groups: 32, updates: 4 },
  hdr: { name: 'mixed commands in HDR 2D', rects: 4, groups: 32, updates: 4, usesLinearColors: true },
  heldBatch: {
    name: 'hold an item transform after a change',
    rects: 4096,
    groups: 0,
    updates: 16,
    motion: 'once',
  },
  movingBatch: { name: 'move a rectangle batch', rects: 4096, groups: 0, updates: 16, motion: 'each' },
  movingItem: { name: 'move a single rectangle', rects: 1, groups: 0, updates: 512, motion: 'each' },
  single: { name: 'one group of canvas items', runs: 1, depth: 1, items: 256 },
  siblings: { name: 'sibling canvas groups', runs: 128, depth: 1, items: 4096 },
  nested: { name: 'nested canvas groups', runs: 32, depth: 4, items: 4096 },
  spans: { name: 'clipped canvas spans', spans: 128, items: 4096 },
  shadows: { name: 'unchanged canvas shadow atlas', lights: 8, casters: 512, updates: 16, edits: false },
  shadowEdits: {
    name: 'canvas shadow caster motion and submission',
    lights: 8,
    casters: 512,
    updates: 4,
    edits: true,
  },
  readback: { name: 'canvas readback row order', ...CANVAS_CAPTURE, updates: 1, readback: true },
};

/** Exercise the same group placement on revisions with and without a reusable command list. */
function groupFit(THREE, group, draw, updates) {
  const object = new THREE.Object3D();
  object.position.set(5, -3, 0);
  object.scale.set(2, 4, 1);
  object.updateMatrixWorld();
  const boxes = Array.from(
    { length: phases },
    (_, i) =>
      new THREE.Box3(new THREE.Vector3(5 + i, -63 - i, 0), new THREE.Vector3(45 + 2 * i, -3 - 2 * i, 0))
  );
  const held = group.groupRectCommands?.();
  const commands = held
    ? (box) => group.fitGroupRectInto(held, box, object)
    : (box) => [group.groupRectCommand(box, object)];
  return (i) => {
    for (let j = 0; j < updates; j++) draw.setCommands(commands(boxes[(i + j) % phases]));
  };
}

/** A backing that changes size on the same texture object, as it can on a frame change. */
export function canvasRebind(draw, texture, frames, commands, updates) {
  return (i) => {
    for (let j = 0; j < updates; j++) {
      const phase = (i + j) % commands.length;
      texture.image = frames[phase % frames.length];
      texture.needsUpdate = true;
      draw.setSource(texture, commands[phase]);
    }
  };
}

/** Move the item without replacing its commands. Each sample ends in a different pose. */
export function canvasMotion(draw, { updates, motion }) {
  const { position, scale } = draw.object;
  return (index) => {
    for (let i = 0; i < updates; i++) {
      if (i === 0 || motion === 'each') {
        const phase = (index + i) % phases;
        position.set(phase + 0.25, 3 * phase - 0.5, 0);
        scale.x = phase & 1 ? -1 : 1;
      }
      draw.writeRecords();
    }
  };
}

function checkTexelSize(hash, draw, texture) {
  const pixels = draw.uniforms.get('params.color_texture_pixel_size')?.value;
  if (pixels?.x !== 1 / texture.image.width || pixels?.y !== 1 / texture.image.height)
    throw new Error(
      `Expected texels of ${texture.image.width}×${texture.image.height}, got ${pixels?.x}×${pixels?.y}`
    );
  hash.update(new Float64Array([pixels.x, pixels.y]));
}

// Only the uniform block limit is read from the context. These timings end before any driver work.
function canvasRenderer() {
  const context = { MAX_UNIFORM_BLOCK_SIZE: 0x8a30, getParameter: () => 65_536 };
  return {
    getRenderTarget: () => null,
    getDrawingBufferSize: (size) => size.set(640, 360),
    getContext: () => context,
    info: { render: { frame: 0 } },
    renderLists: { get: () => ({ transparent: [], sort: () => {} }) },
  };
}

function snapshot(hash, children, batchRecordsOf) {
  for (const { geometry, userData } of children) {
    const { min, max } = geometry.boundingBox;
    const { center, radius } = geometry.boundingSphere;
    const bounds = [...min.toArray(), ...max.toArray(), ...center.toArray(), radius];
    if (!bounds.every(Number.isFinite)) throw new Error('Invalid canvas bounds');
    hash.update(new Float64Array(bounds));
    if (geometry.hasAttribute('attrib_A')) {
      const { floats, words } = batchRecordsOf(geometry);
      hash.update(floats.array);
      hash.update(words.array);
    } else {
      const { world, modulation, instances, instanceUniforms } = userData.attributesConstants;
      const { a, b, c, d, tx, ty } = world;
      const values = [
        a,
        b,
        c,
        d,
        tx,
        ty,
        modulation.r,
        modulation.g,
        modulation.b,
        modulation.a,
        instanceUniforms,
      ];
      if (!values.every(Number.isFinite)) throw new Error('Invalid canvas mesh constants');
      hash.update(new Float64Array(values));
      if (instances) hash.update(instances.words);
    }
  }
}

async function sample(step, samples) {
  const { Session } = await import('node:inspector/promises');
  const session = new Session();
  session.connect();
  try {
    await session.post('HeapProfiler.startSampling', {
      samplingInterval,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    for (let i = 0; i < samples; i++) step(i);
    const { profile } = await session.post('HeapProfiler.stopSampling');
    const rows = allocationRows(
      allocationSites(profile),
      ({ functionName, url }) => (url ? { functionName, file: url.split('/').at(-1) } : { functionName }),
      samples
    );
    return {
      samples: profile.samples.length,
      bytesPerBatch: rows.bytesPerFrame,
      sites: rows.sites.map(({ bytesPerFrame, ...site }) => ({ ...site, bytesPerBatch: bytesPerFrame })),
    };
  } finally {
    session.disconnect();
  }
}

/** New pixel view per capture, with the backing store sized and filled before measurement. */
export function canvasReadback(reverse, { width, height }) {
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 13 + (i >>> 13)) & 255;
  const last = (height - 1) * width * 4;
  let phase;
  function step(index) {
    phase = index & 255;
    pixels[0] = phase;
    pixels[last] = 255 - phase;
    reverse(new Uint8Array(pixels.buffer), width, height);
  }
  function snapshot(hash) {
    if (pixels[0] !== 255 - phase || pixels[last] !== phase) throw new Error('Expected reversed canvas rows');
    hash.update(pixels);
    return pixels[last];
  }
  return { step, snapshot };
}

function measureSteps(step, record, name, warmup, samples) {
  for (let i = 0; i < warmup; i++) step(i);
  const packed = createHash('sha256');
  const ms = [];
  let checksum = 0;
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    step(i);
    ms.push(performance.now() - start);
    checksum = (Math.imul(31, checksum) + record(packed)) >>> 0;
  }
  return { name, checksum, packedSha256: packed.digest('hex'), ...batchTimes(ms) };
}

export async function measureCanvas(server, { samples, allocations, workloads = Object.values(cases) }) {
  const THREE = await server.ssrLoadModule('three');
  const load = (path) => server.ssrLoadModule('/packages/textscene-core/src/' + path);
  const { canvasShaderOf, canvasShaderDraw, disposeCanvasShader } = await load(
    'r3f/canvasShader/canvasShaderDraw.ts'
  );
  const { canvasInstances } = await load('shaders/canvas/canvasMultiMesh.ts');
  const group = await load('r3f/canvasGroup/groupRectCommand.ts');
  const { batchRecordsOf } = await load('shaders/canvas/canvasInstance.ts');
  const { DEFAULT_CANVAS_MAPS, GODOT_CANVAS_TEXTURE_STATE } = await load('shaders/canvas/canvasTexture.ts');
  const { GODOT_SAMPLING } = await load('shaders/uniforms/samplerState.ts');
  const gl = canvasRenderer();
  const code = 'shader_type canvas_item; void fragment(){ COLOR = texture(TEXTURE, UV) * COLOR; }';
  const shader = canvasShaderOf({ code, file: 'res://sprites.gdshader', parameters: {}, textures: {} }, {});
  if (!('item' in shader)) throw new Error(shader.refusal);
  const config = {
    maps: DEFAULT_CANVAS_MAPS,
    textureState: GODOT_CANVAS_TEXTURE_STATE,
    sampling: GODOT_SAMPLING,
    sdf: { texture: null, oversize: 1 },
  };
  const texture = new THREE.DataTexture(new Uint8Array(64 * 32 * 4), 64, 32);
  const animated = new THREE.DataTexture(new Uint8Array(64 * 32 * 4), 64, 32);
  const frames = [animated.image, { data: new Uint8Array(128 * 64 * 4), width: 128, height: 64 }];
  const warmup = 32;
  const results = [];
  const draws = [];
  const steps = [];
  try {
    for (const spec of workloads) {
      if (spec.readback) {
        const { reverseRowsInPlace } = await load('utils/reversedRows.ts');
        const { step, snapshot: record } = canvasReadback(reverseRowsInPlace, spec);
        steps.push(step);
        results.push(measureSteps(step, record, spec.name, warmup, samples));
        continue;
      }
      if (spec.casters) {
        const { TemplateShadows } = await load('r3f/lighting2d/templateShadows.ts');
        const { CanvasShadowAtlas } = await load('shaders/canvas/canvasShadowAtlas.ts');
        const pass = canvasShadows(THREE, TemplateShadows, CanvasShadowAtlas, spec);
        draws.push(pass);
        steps.push(pass.step);
        results.push(measureSteps(pass.step, pass.snapshot, spec.name, warmup, samples));
        continue;
      }
      if (spec.runs || spec.spans) {
        const scene = await load('r3f/canvasGroup/keyedScene.ts');
        const { step, snapshot: record } = spec.spans
          ? canvasSpans(THREE, scene, await load('r3f/canvasKeyWindow.ts'), spec, phases)
          : canvasLayout(THREE, scene, spec, phases);
        steps.push(step);
        results.push(measureSteps(step, record, spec.name, warmup, samples));
        continue;
      }
      const commands = Array.from({ length: phases }, (_, i) => canvasCommands(spec, i, canvasInstances));
      const textureState = { ...config.textureState, usesLinearColors: spec.usesLinearColors ?? false };
      const draw = canvasShaderDraw(gl, shader.item, { ...config, textureState }, commands[0]);
      draws.push(draw);
      draw.setSource(spec.fit ? null : spec.rebind ? animated : texture, commands[0]);
      draw.setColors({ finalModulate: { r: 0.75, g: 0.03, b: 1.125, a: 0.875 }, canvasModulate: white });
      const step = spec.motion
        ? canvasMotion(draw, spec)
        : spec.fit
          ? groupFit(THREE, group, draw, spec.updates)
          : spec.rebind
            ? canvasRebind(draw, animated, frames, commands, spec.updates)
            : (i) => {
                for (let j = 0; j < spec.updates; j++) draw.setCommands(commands[(i + j) % phases]);
              };
      steps.push(step);
      const children = draw.object.children;
      if (!children.length) throw new Error('No canvas batches');
      const record = (packed) => {
        snapshot(packed, children, batchRecordsOf);
        if (spec.rebind) checkTexelSize(packed, shader.item.draw('quad'), animated);
        return children[0].geometry.boundingBox.min.x;
      };
      results.push(measureSteps(step, record, spec.name, warmup, samples));
    }
    if (allocations) {
      for (const [index, step] of steps.entries()) results[index].allocations = await sample(step, samples);
    }
    return {
      threeRevision: THREE.REVISION,
      warmup,
      samples,
      phases,
      workloads,
      samplingInterval: allocations ? samplingInterval : null,
      results,
    };
  } finally {
    for (const draw of draws) draw.dispose();
    animated.dispose();
    texture.dispose();
    disposeCanvasShader(shader.item);
  }
}
