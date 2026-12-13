import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { parseArgs } from 'node:util';

export const WARMUP = 2;

export function templateRequest(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      source: { type: 'string' },
      out: { type: 'string' },
      define: { type: 'string', multiple: true, default: [] },
      samples: { type: 'string', default: '9' },
    },
  });
  if (positionals.length !== 1 || !positionals[0].endsWith('.glsl'))
    throw new Error(
      `Expected one compute template name such as effects/octmap_filter.glsl, got ${JSON.stringify(positionals)}`
    );
  const samples = Number(values.samples);
  if (!Number.isSafeInteger(samples) || samples < 1)
    throw new Error(`Expected a positive integer for --samples, got ${JSON.stringify(values.samples)}`);
  for (const define of values.define)
    if (!/^[a-zA-Z_]\w*(?: [^\n\r]+)?$/.test(define))
      throw new Error(`Expected one macro per --define, got ${JSON.stringify(define)}`);
  const defines = values.define.map((name) => '#define ' + name + '\n').join('');
  return { file: positionals[0], defines, samples, source: values.source, out: values.out };
}

function summary(ms) {
  const sorted = ms.toSorted((a, b) => a - b);
  const at = (p) => sorted[Math.ceil(sorted.length * p) - 1];
  return { medianMs: at(0.5), p90Ms: at(0.9), ms };
}

/** Fresh compute draws per sample. Keep validation, hashing and disposal outside the timings. */
export async function measureTemplate({ file, defines, samples }, { parse, lower, emit, backend }) {
  const times = { parse: [], lower: [], emit: [], glsl: [], total: [] };
  const programs = [];
  for (let i = 0; i < samples + WARMUP; i++) {
    const build = backend();
    const draws = [];
    try {
      const start = performance.now();
      const stage = parse(file, 'compute', defines);
      const parsed = performance.now();
      const passes = lower(stage);
      const lowered = performance.now();
      for (const pass of passes) draws.push(emit(pass));
      const emitted = performance.now();
      const texts = draws.map(({ mesh }) => build(mesh.material));
      const end = performance.now();
      if (!texts.length || texts.some(({ vertex, fragment }) => !vertex || !fragment))
        throw new Error('Expected both GLSL stages of each draw');
      const sha256 = createHash('sha256').update(JSON.stringify(texts)).digest('hex');
      const current = draws.map(({ target }, j) => ({
        kind: target.kind,
        vertexBytes: Buffer.byteLength(texts[j].vertex),
        fragmentBytes: Buffer.byteLength(texts[j].fragment),
      }));
      if (i >= WARMUP) {
        programs.push({ passes: current, sha256 });
        times.parse.push(parsed - start);
        times.lower.push(lowered - parsed);
        times.emit.push(emitted - lowered);
        times.glsl.push(end - emitted);
        times.total.push(end - start);
      }
    } finally {
      for (const { mesh } of draws) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    }
    await setImmediate();
  }
  return {
    file,
    defines,
    samples,
    warmup: WARMUP,
    programs,
    times: Object.fromEntries(Object.entries(times).map(([phase, ms]) => [phase, summary(ms)])),
  };
}
