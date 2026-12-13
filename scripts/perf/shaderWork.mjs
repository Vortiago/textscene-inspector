import { strictEqual } from 'node:assert';
import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { GCProfiler } from 'node:v8';
import { batchTimes } from './batchTimes.mjs';

export const MATERIALS = 16;
export const WARMUP = 5;
export const SAMPLES = 24;

const CANVAS = `shader_type canvas_item;
#include "wave.gdshaderinc"
void fragment() {
  float edge = wave(UV);
  vec4 sample_colour = texture(TEXTURE, UV);
  COLOR = mix(sample_colour, vec4(0.2, 0.5, 0.7, 1.0), smoothstep(0.1, 0.8, edge));
}
`;

const waveAt = (bands) => `uniform float bands = ${bands}.0;
float wave(vec2 p) {
  vec2 centred = p - vec2(0.5);
  float angle = 6.283185 * length(centred) * bands;
  return 0.5 + 0.5 * sin(angle) * cos(p.x * bands);
}
`;

/** A material reload uses new parameters, even when every surface reads one shader file. */
export function shaderInputs(weave) {
  const initial = 'uniform float bands = 7.0;';
  if (!weave.includes(initial)) throw new Error('expected the bands uniform in weave.gdshader');
  return [
    {
      kind: 'spatial',
      edit: (bands) => ({
        source: weave.replace(initial, `uniform float bands = ${bands}.0;`),
        options: { file: 'res://weave.gdshader' },
      }),
    },
    {
      kind: 'canvas_item',
      edit: (bands) => {
        const include = { path: 'res://wave.gdshaderinc', code: waveAt(bands) };
        return {
          source: CANVAS,
          options: {
            file: 'res://wave.gdshader',
            readInclude: (path) => (path === include.path ? include : undefined),
          },
        };
      },
    },
  ];
}

function pauses({ statistics }) {
  return statistics.map(({ gcType, cost, beforeGC, afterGC }) => ({
    type: gcType,
    ms: cost / 1000,
    beforeBytes: beforeGC.heapStatistics.usedHeapSize,
    afterBytes: afterGC.heapStatistics.usedHeapSize,
  }));
}

export const measureSharedEdit = (input, material, options) => measureBatch(input, material, 1, options);
export const measureDistinctEdits = (input, material, options) =>
  measureBatch(input, material, MATERIALS, options);

/** Time construction only. Validate each new binding before releasing the batch. */
async function measureBatch({ kind, edit }, { prepare, dispose, bands }, editCount, { gc } = {}) {
  const samples = [];
  const collections = [];
  const hash = createHash('sha256');
  const held = new Array(MATERIALS);
  let parsedTrees = 0;
  for (let batch = 0; batch < WARMUP + SAMPLES; batch++) {
    const first = 1 + batch * MATERIALS;
    const edits = Array.from({ length: editCount }, (_, i) => edit(first + i));
    const inputs = Array.from({ length: MATERIALS }, (_, i) => edits[i % editCount]);
    try {
      const profiler = gc && batch >= WARMUP ? new GCProfiler() : undefined;
      profiler?.start();
      try {
        const start = performance.now();
        for (let i = 0; i < MATERIALS; i++) {
          const { source, options } = inputs[i];
          held[i] = prepare(source, options);
        }
        if (batch >= WARMUP) samples.push(performance.now() - start);
      } finally {
        if (profiler) collections.push(pauses(profiler.stop()));
      }
      if (batch >= WARMUP && held[0].tree) parsedTrees += new Set(held.map((result) => result.tree)).size;
      for (let i = 0; i < MATERIALS; i++) {
        const value = bands(held[i]);
        strictEqual(value, first + (i % editCount));
        hash.update(`${value}\n`);
      }
    } finally {
      for (const material of held) if (material) dispose?.(material);
      held.fill(undefined);
    }
    // A WeakRef keeps a material alive until this job ends, even after disposal.
    await setImmediate();
  }
  return {
    kind,
    distinct: editCount > 1,
    ...(parsedTrees && { treesPerBatch: parsedTrees / SAMPLES }),
    ...batchTimes(samples.map((time) => Number(time.toFixed(4)))),
    ...(gc && { collections }),
    defaultsSha256: hash.digest('hex'),
  };
}
