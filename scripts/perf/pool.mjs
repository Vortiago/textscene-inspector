import { spawnSync } from 'node:child_process';
import { hash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { batchTimes } from './batchTimes.mjs';
import { compareReports } from './compare.mjs';
import { withEditPlan } from './editPlan.mjs';
import { hostActivity, hostCounters } from './hostActivity.mjs';

const widths = [1, 2, 4, 'auto'];
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

function save(path, value) {
  const json = JSON.stringify(value, null, 2) + '\n';
  if (existsSync(path) && readFileSync(path, 'utf8') === json) return;
  writeFileSync(path + '.tmp', json);
  renameSync(path + '.tmp', path);
}

export function launchArguments({ host, width, manifest, out, port }) {
  return [
    fileURLToPath(new URL('./edits.mjs', import.meta.url)),
    manifest,
    '--host',
    host,
    '--render-thread',
    'page',
    '--jobs',
    '--job-events',
    '--job-width',
    String(width),
    '--port',
    String(port),
    '--out',
    out,
  ];
}

function launch(entry) {
  const { out } = entry;
  const log = openSync(out + '.log', 'wx');
  try {
    const result = spawnSync(process.execPath, launchArguments(entry), { stdio: ['ignore', log, log] });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Exit ${result.status ?? result.signal}. See ${out}.log`);
  } finally {
    closeSync(log);
  }
}

function checkRecording(record, host, width) {
  const profile = record?.profile;
  if (
    profile?.host !== host ||
    profile.mode !== 'events' ||
    profile.sample?.trace?.policy?.requested !== width
  )
    throw new Error(`Expected a ${host} job recording at width ${width}`);
  if (!profile.samples?.every((sample) => Object.hasOwn(sample, 'memory')))
    throw new Error('Missing memory measurement status');
  const { jobs } = profile.sample.trace;
  if (!jobs?.some((job) => job.attempts.some((a) => a.path === 'worker' && a.outcome === 'success')))
    throw new Error('No successful worker execution');
  if (jobs.some((job) => job.outcome === 'failed' || job.attempts.some((a) => a.path === 'in-thread')))
    throw new Error('Worker failure or local retry in controlled replay');
  compareReports([record, record]);
}

class WorkloadChange extends Error {}

function checkInputs(source, expected, found) {
  if (!isDeepStrictEqual(expected, found))
    throw new WorkloadChange(
      `${source} – changed workload, expected ${JSON.stringify(expected)}, found ${JSON.stringify(found)}`
    );
}

function recording(output, folder, entry, inputs) {
  const file = join(folder, 'edits.json');
  const record = read(join(output, file));
  checkRecording(record, entry.host, entry.width);
  checkInputs(file, inputs, {
    replaySha256: record.replaySha256,
    contentsSha256: record.edits.map((edit) => edit.sha256.contents),
  });
  return { ...entry, file, record };
}

function compareWidths(runs) {
  const baseline = runs.filter((run) => run.width === 1);
  const { bundleSha256, extensionSha256, profile } = baseline[0].record;
  for (const { record } of runs)
    if (record.bundleSha256 !== bundleSha256 || record.extensionSha256 !== extensionSha256)
      throw new Error('Build changed between job widths');
  const images = profile.samples.map((sample) => sample.rgbaSha256);
  const comparisons = widths.slice(1).map((width) => {
    const other = runs.filter((run) => run.width === width);
    const pairs = baseline.flatMap((left, i) => [left, other[i]]);
    return {
      width,
      files: pairs.map(({ file }) => file),
      ...compareReports(pairs.map(({ record }) => record)),
    };
  });
  const memory = widths.map((width) => {
    const peaks = runs
      .filter((run) => run.width === width)
      .map(({ record }) => {
        const measured = record.profile.samples.flatMap(({ memory }) =>
          memory ? [memory.peakRendererRssBytes] : []
        );
        return measured.length ? Math.max(...measured) : null;
      });
    const available = peaks.filter((peak) => peak !== null);
    const stats = available.length ? batchTimes(available) : null;
    return {
      width,
      peakRendererRssBytes: peaks,
      measured: available.length,
      medianBytes: stats?.medianMs ?? null,
      p90Bytes: stats?.p90Ms ?? null,
    };
  });
  return { images, comparisons, memory };
}

function schedule(hosts, samples) {
  const order = [];
  for (let round = 0; round < samples; round++) {
    // A balanced Latin square changes both position and predecessor across four rounds.
    for (const offset of [0, 1, 3, 2]) {
      const width = widths[(round + offset) % widths.length];
      for (const host of hosts) order.push({ host, round: round + 1, width });
    }
  }
  return order;
}

export async function measurePool(
  { manifest, output, host = 'both', samples = 3, resume = false, port = 9520 },
  run = launch
) {
  if (
    !manifest ||
    !output ||
    !['web', 'vscode', 'both'].includes(host) ||
    !Number.isSafeInteger(samples) ||
    samples < 1 ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw new Error(
      'Usage: pnpm perf:pool <plan.json> --out <folder> [--host web|vscode|both] [--samples 3] [--port 9520] [--resume]'
    );
  const hosts = host === 'both' ? ['web', 'vscode'] : [host];
  const order = schedule(hosts, samples);
  const config = { order, manifest: resolve(manifest), planSha256: hash('sha256', readFileSync(manifest)) };
  const index = join(output, 'runs.json');
  const state = resume ? read(index) : { config, attempts: {} };
  if (!isDeepStrictEqual(config, state.config))
    throw new Error('Resume with the same plan, host and sample count');
  const inputs = await withEditPlan(manifest, output, ({ replaySha256, changes }) => ({
    replaySha256,
    contentsSha256: changes.map(({ contents }) => hash('sha256', contents)),
  }));
  if (state.inputs) checkInputs(manifest, state.inputs, inputs);
  state.inputs = inputs;
  if (!resume) mkdirSync(output);
  const complete = [];
  const pending = [];
  const errors = [];
  const summary = (host) => join(output, host + '.json');
  // Verify every saved input before replacing even the first missing measurement.
  for (const entry of order) {
    const { host, width, round } = entry;
    const key = `${host}-${round}-${width}`;
    const attempts = (state.attempts[key] ??= []);
    const attempt = { ok: false };
    if (attempts.at(-1)?.ok === true) {
      const previous = key + '-' + attempts.length;
      try {
        complete.push(recording(output, previous, entry, inputs));
        continue;
      } catch (error) {
        if (error instanceof WorkloadChange) errors.push(error.message);
        // Keep the launch history intact even if a saved file has since disappeared.
        attempt.replaces = `${previous} – ${error.message}`;
      }
    }
    if (resume) rmSync(summary(host), { force: true });
    pending.push({ entry, key, attempts, attempt });
  }
  if (errors.length) throw new Error(errors.join('\n'));
  for (const { entry, key, attempts, attempt } of pending) {
    attempts.push(attempt);
    save(index, state);
    const folder = key + '-' + attempts.length;
    try {
      const before = hostCounters();
      try {
        await run({ ...entry, out: join(output, folder), manifest, port });
      } finally {
        const after = hostCounters();
        attempt.activity = hostActivity(before, after) ?? {
          processors: before.processors,
          available: before.available,
          wallMs: after.at - before.at,
        };
      }
      complete.push(recording(output, folder, entry, inputs));
      attempt.ok = true;
    } catch (error) {
      attempt.reason = `${folder} – ${error.message}`;
      if (error instanceof WorkloadChange) throw error;
      errors.push(attempt.reason);
    } finally {
      save(index, state);
    }
  }
  for (const host of hosts) {
    const runs = complete.filter((entry) => entry.host === host).sort((a, b) => a.round - b.round);
    if (runs.length !== widths.length * samples) continue;
    try {
      save(summary(host), compareWidths(runs));
    } catch (error) {
      rmSync(summary(host), { force: true });
      errors.push(`${host} – ${error.message}`);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      host: { type: 'string' },
      samples: { type: 'string', default: '3' },
      port: { type: 'string', default: '9520' },
      resume: { type: 'boolean' },
    },
  });
  await measurePool({
    manifest: positionals.length === 1 && positionals[0],
    output: values.out,
    host: values.host,
    samples: Number(values.samples),
    resume: values.resume,
    port: Number(values.port),
  });
  console.log(`Verified all worker widths. Recordings and comparisons in ${values.out}`);
}
