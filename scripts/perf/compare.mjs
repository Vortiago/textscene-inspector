import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { batchTimes } from './batchTimes.mjs';

function timings({ ms, collections, allocations }, samples, label) {
  if (!Array.isArray(ms) || ms.length !== samples || ms.some((t) => !Number.isFinite(t) || t < 0))
    throw new Error(`Invalid or missing samples for ${label}`);
  const { medianMs, p90Ms, maxMs, totalMs } = batchTimes(ms);
  const metrics = { medianMs, p90Ms, maxMs, totalMs };
  if (allocations !== undefined) {
    if (!Number.isFinite(allocations?.bytesPerBatch) || allocations.bytesPerBatch < 0)
      throw new Error(`Invalid allocation count for ${label}`);
    metrics.bytesPerBatch = allocations.bytesPerBatch;
  }
  if (collections !== undefined) {
    if (!Array.isArray(collections) || collections.length !== samples || !collections.every(Array.isArray))
      throw new Error(`Missing GC samples for ${label}`);
    const pauses = collections.flat().map((entry) => entry?.ms);
    if (pauses.some((t) => !Number.isFinite(t) || t < 0)) throw new Error(`Invalid GC time for ${label}`);
    metrics.gcTotalMs = pauses.reduce((total, t) => total + t, 0);
    metrics.gcLongestMs = pauses.reduce((max, t) => Math.max(max, t), 0);
  }
  return metrics;
}

function cases({ results, times, programs, samples }) {
  if (times) {
    if (
      !Array.isArray(programs) ||
      programs.length !== samples ||
      !programs.every((program) => program?.sha256)
    )
      throw new Error('Missing template output');
    return Object.entries(times).map(([label, measure]) => ({ label, output: programs, measure }));
  }
  if (!Array.isArray(results)) throw new Error('Expected CPU results');
  return results.map((measure) => {
    const {
      name,
      phase,
      kind,
      distinct,
      defaultsSha256,
      checksum,
      finalRowsSha256,
      packedSha256,
      cameraSha256,
      casterSha256,
    } = measure;
    if (name && Number.isSafeInteger(checksum))
      return {
        label: name,
        output: { checksum, finalRowsSha256, packedSha256, cameraSha256, casterSha256 },
        measure,
      };
    if (!phase || !kind || typeof distinct !== 'boolean' || !defaultsSha256)
      throw new Error('Expected a shader edit digest or light checksum');
    const label = `${phase} ${kind} (${distinct ? 'distinct' : 'shared'})`;
    return { label, output: defaultsSha256, measure };
  });
}

function run(report) {
  const setup = { ...report };
  for (const field of ['root', 'results', 'times', 'programs']) delete setup[field];
  const { node, cpu, samples, warmup } = setup;
  if (
    !node ||
    !cpu ||
    !Number.isSafeInteger(samples) ||
    samples < 1 ||
    !Number.isSafeInteger(warmup) ||
    warmup < 0
  )
    throw new Error('Expected CPU reports from perf:lights, perf:shaders, perf:canvas or perf:templates');
  const rows = new Map();
  for (const { label, output, measure } of cases(report)) {
    if (rows.has(label)) throw new Error(`Duplicate case ${label}`);
    rows.set(label, { output, metrics: timings(measure, samples, label) });
  }
  if (!rows.size) throw new Error('No measurements');
  return { setup, rows };
}

/** Each pair has a control first. Summarise runs independently to keep one slow process visible. */
export function compareReports(reports) {
  if (!reports.length || reports.length % 2) throw new Error('Expected one or more before/after pairs');
  const runs = reports.map(run);
  const { setup, rows } = runs[0];
  const results = [];
  for (const [index, other] of runs.entries()) {
    if (!isDeepStrictEqual(setup, other.setup))
      throw new Error(`Report ${index + 1} used a different environment or workload`);
    if (rows.size !== other.rows.size) throw new Error(`Report ${index + 1} has different cases`);
  }
  for (const [label, { output, metrics }] of rows) {
    const values = runs.map(({ rows }, index) => {
      const row = rows.get(label);
      if (!row || !isDeepStrictEqual(row.output, output))
        throw new Error(`Report ${index + 1} differs for ${label}`);
      if (
        'gcTotalMs' in metrics !== 'gcTotalMs' in row.metrics ||
        'bytesPerBatch' in metrics !== 'bytesPerBatch' in row.metrics
      )
        throw new Error('Mixed profiled and unprofiled runs');
      return row.metrics;
    });
    for (const key of Object.keys(metrics)) {
      const series = values.map((item) => item[key]);
      const median = (side) => batchTimes(series.filter((_, index) => index % 2 === side)).medianMs;
      const before = median(0);
      const after = median(1);
      const percent = before ? (100 * (after - before)) / before : null;
      results.push({ label, metric: key, before, after, percent, series });
    }
  }
  return { setup, pairs: runs.length / 2, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' } } });
  const reports = await Promise.all(
    positionals.map(async (path) => JSON.parse(await readFile(path, 'utf8')))
  );
  const result = compareReports(reports);
  if (values.out)
    await writeFile(values.out, JSON.stringify({ files: positionals, ...result }, null, 2) + '\n');
  console.table(
    result.results.map(({ label, metric, before, after, percent }) => ({
      label,
      metric,
      before: +before.toFixed(4),
      after: +after.toFixed(4),
      percent: percent?.toFixed(1) ?? 'n/a',
    }))
  );
}
