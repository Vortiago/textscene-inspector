#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { REPO_ROOT } from '../../../scripts/repoRoot.mjs';
import { batchTimes } from '../../../scripts/perf/batchTimes.mjs';
import { launchGpuCompositedBrowser } from '../../../scripts/showcase/browser.mjs';
import { withConsumerPage } from '../tests/consumer.mjs';
import {
  IMAGE_GRID,
  IMAGE_SIDES,
  LANES_PER_GROUP,
  ORDERED_LANES,
  ORDERED_SIZES,
} from '../tests/compute/consumer/workload.mjs';

const PAGE_DIR = join(REPO_ROOT, 'apps/textscene-three-godot-shaders/tests/compute/consumer/page');

/** The issue measured one, two and four workers; more cores than four rarely sit idle in an editor. */
const WORKER_COUNTS = [1, 2, 4];

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    samples: { type: 'string', default: '12' },
    warmup: { type: 'string', default: '3' },
  },
});
const samples = Number(values.samples);
const warmup = Number(values.warmup);

/** A digest of the output as `perf:compare` keeps one: the first 48 bits of its SHA-256. */
const checksumOf = (sha256) => Number.parseInt(sha256.slice(0, 12), 16);

/** Every sample's output must be Godot's, or the times measure the wrong work. */
function checkedHash(timing, size, label) {
  const [hash, ...others] = timing.hashes;
  if (others.length > 0 || hash !== size.sha256)
    throw new Error(`${label}: expected the output ${size.sha256}, found ${timing.hashes.join(', ')}`);
  return hash;
}

async function steadyRow(page, size, workers) {
  const label = `${size.groups * LANES_PER_GROUP} invocations, ${workers} workers`;
  const timing = await page.evaluate((request) => globalThis.timeComputeDispatch(request), {
    text: ORDERED_LANES,
    groups: size.groups,
    bytes: size.bytes,
    workers,
    warmups: warmup,
    samples,
  });
  const hash = checkedHash(timing, size, label);
  return { name: label, checksum: checksumOf(hash), ms: timing.ms, path: timing.path, reason: timing.reason };
}

/** The first dispatch on a new runner: worker start, script load and the program's first message. */
async function startupRow(page, size, workers) {
  const ms = [];
  for (let index = 0; index < samples; index++) {
    const timing = await page.evaluate((request) => globalThis.timeComputeDispatch(request), {
      text: ORDERED_LANES,
      groups: size.groups,
      bytes: size.bytes,
      workers,
      warmups: 0,
      samples: 0,
    });
    ms.push(timing.startupMs);
  }
  return {
    name: `startup, ${size.groups * LANES_PER_GROUP} invocations, ${workers} workers`,
    checksum: checksumOf(size.sha256),
    ms,
  };
}

/** One image size on the workers and as WebGL2 draws; both outputs must be one image. */
async function imageRows(page, side) {
  const rows = [];
  const hashes = new Set();
  for (const isGpu of [false, true]) {
    const timing = await page.evaluate((request) => globalThis.timeImageDispatch(request), {
      text: IMAGE_GRID,
      side,
      isGpu,
      warmups: warmup,
      samples,
    });
    timing.hashes.forEach((hash) => hashes.add(hash));
    rows.push({
      name: `image ${side}x${side}, ${timing.path}`,
      checksum: checksumOf(timing.hashes[0]),
      ms: timing.ms,
      path: timing.path,
      reason: timing.reason,
    });
  }
  if (hashes.size !== 1)
    throw new Error(
      `image ${side}x${side}: expected one output on both paths, found ${[...hashes].join(', ')}`
    );
  return rows;
}

const report = await withConsumerPage(
  { pageDir: PAGE_DIR, module: 'computePage.js', harness: 'perfCompute', launch: launchGpuCompositedBrowser },
  async (page) => {
    const results = [];
    for (const workers of WORKER_COUNTS) {
      results.push(await startupRow(page, ORDERED_SIZES[0], workers));
      for (const size of ORDERED_SIZES) results.push(await steadyRow(page, size, workers));
    }
    for (const side of IMAGE_SIDES) results.push(...(await imageRows(page, side)));
    return {
      node: process.version,
      cpu: cpus()[0]?.model,
      browser: await page.evaluate(() => navigator.userAgent),
      samples,
      warmup,
      results,
    };
  }
);
const text = JSON.stringify(report, null, 2);
if (values.out) await writeFile(values.out, text + '\n');
else console.log(text);
for (const { name, ms } of report.results)
  console.error(`${name}: median ${batchTimes(ms).medianMs.toFixed(1)} ms`);
