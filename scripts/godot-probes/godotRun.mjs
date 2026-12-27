import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { mapPool } from '../compare-docs/godotLinks/pool.mjs';
import { godotSpawnPlan } from '../godot-ref/run.mjs';
import { xvfbSupportsAutoDisplay } from '../godot-ref/engineTools.mjs';
import { GODOT_VERSION } from '../godotVersion.mjs';

/** A verdict run on twenty thousand shaders prints about 600 characters of standard error per refusal. */
const OUTPUT_CHARACTERS_AT_MOST = 256 * 1024 * 1024;

// An X server failure can precede thousands of lines of Godot shutdown errors.
const ERROR_CONTEXT = 2048;

function failureOutput({ stdout, stderr }) {
  const text = stderr.trim() || stdout.trim();
  if (text.length <= 2 * ERROR_CONTEXT) return text;
  return `${text.slice(0, ERROR_CONTEXT)}\n…\n${text.slice(-ERROR_CONTEXT)}`;
}

const GIB = 1024 ** 3;

// A 500-shader verdict run held 1.4 GiB. Budget 2 GiB each and leave 4 GiB for the host.
function probeWorkerCount({
  available = availableParallelism(),
  bytes = process.availableMemory(),
  limit = Number(process.env.GODOT_PROBE_WORKERS ?? 2),
} = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 4)
    throw new RangeError(`Expected GODOT_PROBE_WORKERS from 1 to 4, got ${limit}`);
  const byMemory = Math.max(1, Math.floor((bytes / GIB - 4) / 2));
  return Math.min(available, byMemory, limit);
}

/** Written only by spawnGodot. Display slots rotate after 64 starts. */
let runsStarted = 0;
const FIRST_SERVER = 100;
const SERVERS_APART = 8;
const SERVER_SLOTS = 64;

/** Skip an occupied slot by a full rotation so parallel searches keep their spacing. */
export function probeDisplay(index, occupied) {
  let number = FIRST_SERVER + (index % SERVER_SLOTS) * SERVERS_APART;
  while (occupied(number)) number += SERVER_SLOTS * SERVERS_APART;
  return number;
}

/** Frames a main script draws before it reads its viewports: the first frames compile the pipelines. */
export const FRAMES_BEFORE_READ = 4;

const PLAIN_PROJECT = `config_version=5

[application]
run/main_scene="res://main.tscn"

[display]
window/size/viewport_width=64
window/size/viewport_height=64
`;

/** The project file, with `settings` as sections of their own after the plain project's. */
export const projectGodot = (settings = '') => (settings ? `${PLAIN_PROJECT}\n${settings}` : PLAIN_PROJECT);

const MAIN_SCENE = `[gd_scene load_steps=2 format=3]

[ext_resource type="Script" path="res://main.gd" id="1"]

[node name="Main" type="Node"]
script = ExtResource("1")
`;

/**
 * Arguments after the project path, project `settings`, and `before`: the arguments of an earlier run.
 * @typedef {{ arguments?: string[], settings?: string, before?: string[] }} RunOptions
 */

/**
 * Godot's standard output for a project whose one scene runs `mainScript`. Throws on an error exit.
 *
 * @canonical A scratch Godot project run once, its standard output read
 * @param {string} mainScript
 * @param {Record<string, string>} files
 * @param {RunOptions} [options]
 */
export async function runGodotScript(mainScript, files, options = {}) {
  const result = await runGodotScriptToExit(mainScript, files, options);
  if (result.status !== 0) throw new Error(`godot exited with ${result.status}:\n${failureOutput(result)}`);
  return result.stdout;
}

/** For a run that may end Godot, which prints its crash report and exits with 134. */
export async function runGodotScriptToExit(
  mainScript,
  files,
  { arguments: extra = [], settings, before } = {}
) {
  const directory = writeProject({ 'main.gd': mainScript, ...files }, settings);
  try {
    if (before) {
      const result = await runInProject(directory, before);
      if (result.status !== 0)
        throw new Error(`godot ${before.join(' ')} exited with ${result.status}:\n${failureOutput(result)}`);
    }
    return await runInProject(directory, extra);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** One run in `directory`, started once more when it did not start. Throws on a spawn error. */
async function runInProject(directory, extra) {
  const first = await spawnGodot(directory, extra);
  const result = failedToStart(first) ? await spawnGodot(directory, extra) : first;
  if (result.error?.code === 'ENOENT') {
    throw new Error(
      `run godot: ${result.error.message}. Godot ${GODOT_VERSION} and xvfb-run must be on the path, as in the CI image`
    );
  }
  if (result.error) throw new Error(`run godot: ${result.error.message}`);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** A scratch project of one scene with `files` beside it, in folders where a name has any. */
function writeProject(files, settings) {
  const directory = mkdtempSync(join(tmpdir(), 'godot-project-'));
  const project = { 'project.godot': projectGodot(settings), 'main.tscn': MAIN_SCENE, ...files };
  for (const [name, text] of Object.entries(project)) {
    const path = join(directory, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return directory;
}

/** `error` for a run that did not start, did not exit in time, or printed more than a run may. */
function spawnGodot(directory, extra) {
  const autoDisplay = xvfbSupportsAutoDisplay();
  const firstServer = autoDisplay
    ? null
    : probeDisplay(runsStarted++, (id) => existsSync(`/tmp/.X${id}-lock`));
  const plan = godotSpawnPlan(['--path', directory, ...extra], { display: true, autoDisplay, firstServer });
  return new Promise((resolve) => {
    // Its own process group, so a stop reaches `xvfb-run`, Godot and Xvfb, not only `timeout`.
    const child = spawn(plan.command, plan.argv, { env: plan.env, detached: true });
    const output = { stdout: '', stderr: '' };
    let error;
    const stop = (reason) => {
      error ??= reason;
      killGroup(child);
    };
    const timer = setTimeout(() => stop(new Error(`no exit within ${plan.timeoutMs} ms`)), plan.timeoutMs);
    for (const stream of ['stdout', 'stderr']) {
      child[stream].setEncoding('utf8');
      child[stream].on('data', (text) => {
        output[stream] += text;
        if (output[stream].length > OUTPUT_CHARACTERS_AT_MOST)
          stop(new Error(`more than ${OUTPUT_CHARACTERS_AT_MOST} characters on ${stream}`));
      });
    }
    child.on('error', (spawnError) => {
      error ??= spawnError;
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ ...output, status, error });
    });
  });
}

/** SIGKILL to `child`'s whole process group. A group that has already exited needs none. */
function killGroup(child) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch (error) {
    if (error.code !== 'ESRCH')
      throw new Error(`kill the group of godot run ${child.pid}: ${error.message}`, { cause: error });
  }
}

/**
 * No items make one empty chunk, so the caller still reads Godot's version.
 *
 * @canonical Items run in chunks, one Godot run for each chunk at once
 */
export function inChunksAtOnce(items, run) {
  return inChunksOfAtMost(items, Infinity, run);
}

/**
 * No more chunks than Godot runs at once where that keeps the size. No items make one empty chunk.
 *
 * @canonical Items run in chunks of a bounded size, as many at once as Godot runs at once
 */
export function inChunksOfAtMost(items, sizeAtMost, run, capacity) {
  const countAtOnce = probeWorkerCount(capacity);
  const size = Math.max(1, Math.min(sizeAtMost, Math.ceil(items.length / countAtOnce)));
  const count = Math.max(1, Math.ceil(items.length / size));
  const chunks = Array.from({ length: count }, (_, index) => items.slice(index * size, (index + 1) * size));
  return mapPool(chunks, countAtOnce, (chunk) => run(chunk));
}

/**
 * @canonical Items run one Godot run each, as many at once as Godot runs at once
 */
export function eachAtOnce(items, run, capacity) {
  return mapPool(items, probeWorkerCount(capacity), (item) => run(item));
}

/**
 * Answers from two engines would mix otherwise.
 *
 * @canonical The one Godot and adapter of several Godot runs
 */
export function oneGodot(runs) {
  const [first] = runs;
  const other = runs.find((run) => run.godot !== first.godot || run.adapter !== first.adapter);
  if (other) {
    throw new Error(
      `expected one Godot, got ${first.godot} on ${first.adapter ?? 'any adapter'} and ${other.godot} on ${other.adapter ?? 'any adapter'}`
    );
  }
  return first;
}

/** The spawn errors of a Godot or xvfb that did not start, which one more start may clear. */
const START_ERRORS = new Set(['ENOENT', 'EAGAIN']);

/** One more start is allowed. A crash, a timeout and an overflow all show that the run started. */
const failedToStart = (result) =>
  result.error === undefined
    ? result.status !== 0 && result.stdout.trim() === ''
    : START_ERRORS.has(result.error.code);

/** The text after the first `prefix` line of Godot's `stdout`. Throws when Godot printed none. */
export function printedField(stdout, prefix) {
  const line = stdout.split('\n').find((text) => text.startsWith(prefix));
  if (!line) throw new Error(`expected a "${prefix}" line in Godot's output, found none`);
  return line.slice(prefix.length).trim();
}

/** The RGBA8 bytes of each `<prefix><name> <hex>` line of Godot's `stdout`, keyed by name. */
export function printedImages(stdout, prefix) {
  const images = new Map();
  for (const line of stdout.split('\n').filter((text) => text.startsWith(prefix))) {
    const [name, hex = ''] = line.slice(prefix.length).trim().split(' ');
    images.set(name, Uint8Array.from(Buffer.from(hex, 'hex')));
  }
  return images;
}

/** Refuses an answer from any Godot but the pinned release. */
export function requireGodotVersion(version) {
  if (!version.startsWith(`${GODOT_VERSION}-stable`)) {
    throw new Error(`expected Godot ${GODOT_VERSION}, got ${version}`);
  }
}
