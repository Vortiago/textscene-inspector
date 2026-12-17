#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { GODOT_VERSION } from '../../godotVersion.mjs';
import { runGodotScript } from '../godotRun.mjs';
import { sha256 } from '../materialTexts.mjs';

const DISPATCH_SCRIPT = join(import.meta.dirname, 'dispatch.gd');

const DEFAULT_CASES = 'apps/textscene-three-godot-shaders/tests/compute/cases.mjs';
export const DEFAULT_ANSWERS = 'apps/textscene-three-godot-shaders/tests/compute/godot-compute-answers.json';

/** An output larger than this is kept as its hash: the 131,072-word case would add 1 MiB of hex. */
const KEPT_BYTES_AT_MOST = 64 * 1024;

/** The output as recorded: its hex, or its hash and length when it is large. */
export function recordedOutput(hex) {
  const byteLength = hex.length / 2;
  if (byteLength <= KEPT_BYTES_AT_MOST) return { hex };
  return { byteLength, sha256: sha256(Buffer.from(hex, 'hex')) };
}

/** Godot's error lines without the stage source it prints after them, which would fill the record. */
export function briefVerdict({ kind, message }) {
  if (message === undefined) return { kind };
  const source = message.indexOf("\nStage '");
  return { kind, message: (source === -1 ? message : message.slice(0, source)).trimEnd() };
}

/** The hash of every file a case reads, so a stale answer shows. */
export const caseHash = (spec) =>
  sha256(
    JSON.stringify([
      spec.files ?? {},
      spec.raw ?? '',
      spec.version ?? '',
      spec.resources,
      spec.dispatches,
      spec.specialization ?? [],
    ])
  );

/** The `CASE` lines of Godot's output, by case name. Throws when a case printed none. */
export function parseDispatchOutput(stdout, cases) {
  const device = stdout.match(/^DEVICE (.*)$/m)?.[1];
  if (!device)
    throw new Error(`expected a DEVICE line in Godot's output, found none:\n${stdout.slice(-2048)}`);
  const printed = new Map(
    stdout
      .split('\n')
      .filter((line) => line.startsWith('CASE '))
      .map((line) => JSON.parse(line.slice('CASE '.length)))
      .map((entry) => [entry.name, entry])
  );
  const missing = cases.find((spec) => !printed.has(spec.name));
  if (missing)
    throw new Error(
      `expected Godot's answer for case "${missing.name}", found none:\n${stdout.slice(-4096)}`
    );
  return { device, printed };
}

/** Every case's files, each case in its own folder, and the `cases.json` that names them. */
function projectFiles(cases) {
  const files = {};
  const specs = cases.map((spec, index) => {
    const folder = `case${index}`;
    for (const [name, text] of Object.entries(spec.files ?? {})) files[`${folder}/${name}`] = text;
    const dispatched = {
      name: spec.name,
      raw: spec.raw,
      version: spec.version,
      resources: spec.resources,
      dispatches: spec.dispatches,
      specialization: spec.specialization,
      compileOnly: spec.compileOnly,
    };
    return spec.shader === undefined ? dispatched : { ...dispatched, shader: `${folder}/${spec.shader}` };
  });
  return { ...files, 'cases.json': JSON.stringify(specs) };
}

/** Godot's answers for `cases`: the engine, the device, and each case's verdict and outputs. */
export async function recordComputeCases(cases) {
  // The editor import turns each .glsl into an RDShaderFile, and exits 0 even for a refused file.
  const stdout = await runGodotScript(readFileSync(DISPATCH_SCRIPT, 'utf8'), projectFiles(cases), {
    before: ['--headless', '--import'],
    arguments: ['--script', 'res://main.gd'],
  });
  const { device, printed } = parseDispatchOutput(stdout, cases);
  const answers = Object.fromEntries(
    cases.map((spec) => {
      const { verdict, outputs = {} } = printed.get(spec.name);
      const recorded = Object.fromEntries(
        Object.entries(outputs).map(([key, hex]) => [key, recordedOutput(hex)])
      );
      return [spec.name, { hash: caseHash(spec), verdict: briefVerdict(verdict), outputs: recorded }];
    })
  );
  return { godot: GODOT_VERSION, device, cases: answers };
}

async function main([casesPath = DEFAULT_CASES, outPath = DEFAULT_ANSWERS]) {
  const { COMPUTE_CASES } = await import(pathToFileURL(resolve(casesPath)).href);
  const answers = await recordComputeCases(COMPUTE_CASES);
  writeFileSync(outPath, `${JSON.stringify(answers, null, 2)}\n`);
  console.log(
    `recorded ${Object.keys(answers.cases).length} compute cases on ${answers.device} to ${outPath}`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
