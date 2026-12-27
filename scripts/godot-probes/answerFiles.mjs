import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkGenerated, writeGenerated } from '../generatedFile.mjs';
import {
  answerSourceDifference,
  canonicalAnswers,
  renderAnswersFile,
  staleFamilies,
} from './answerDigest.mjs';

const REQUIRED = ['probes', 'random', 'operators', 'corpus', 'expressions', 'heads'];
const FAMILIES = [...REQUIRED, 'materials'];
const MATERIAL_TEXTS = 'material-texts';
const REBUILD_LIVE =
  'Run `pnpm godot:probes --check` in the CI image with this checkout mounted to rebuild the live answers.';

const pathOf = (directory, family) => join(directory, `${family}.json`);

function readJson(path, { checkingFullSweep = false } = {}) {
  const text = readFileSync(path, 'utf8');
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    throw new TypeError(`Expected a JSON object, got ${text.slice(0, 50)}`);
  } catch (cause) {
    // A full sweep can report the first stale line without keeping anything from the old file.
    if (checkingFullSweep) return undefined;
    throw new Error(`Invalid answers in ${path}. ${cause.message}`, { cause });
  }
}

export class AnswerFiles {
  constructor(directory) {
    this.committed = join(directory, 'godot-answers.json');
    this.live = join(directory, '.godot-answers');
    this.rejected = join(this.live, 'rejected');
  }

  read({ requireLive, requireMaterials }) {
    const committed = readJson(this.committed);
    const recorded = FAMILIES.filter((family) => existsSync(pathOf(this.live, family)));
    const hasTexts = existsSync(pathOf(this.live, MATERIAL_TEXTS));
    const needsMaterials = requireMaterials || hasTexts || recorded.includes('materials');
    if (recorded.length === 0 && !requireLive && !needsMaterials) return { committed };
    const required = needsMaterials ? FAMILIES : REQUIRED;
    const missing = required.filter((family) => !recorded.includes(family));
    if (needsMaterials && !hasTexts) missing.push(MATERIAL_TEXTS);
    if (missing.length > 0) {
      throw new Error(
        `Expected live Godot answers in ${this.live}, missing ${missing.join(', ')}. ${REBUILD_LIVE}`
      );
    }
    const records = recorded.map((family) => [family, readJson(pathOf(this.live, family))]);
    const answers = canonicalAnswers(Object.fromEntries(records));
    const source = answerSourceDifference(committed, answers.probes);
    const stale = staleFamilies(answers, committed);
    if (source || stale.length > 0) {
      const mismatch = stale.length ? `Digests differ for ${stale.join(', ')}.` : undefined;
      const reason = [source, mismatch].filter(Boolean).join(' ');
      throw new Error(`Expected ${this.live} to match ${this.committed}. ${reason} ${REBUILD_LIVE}`);
    }
    return { committed, answers };
  }

  materialTexts() {
    const path = pathOf(this.live, MATERIAL_TEXTS);
    if (!existsSync(path))
      throw new Error(`Expected Godot's material texts in ${path}, found none. ${REBUILD_LIVE}`);
    return readJson(path);
  }

  async record(capture, { check }) {
    // A failed capture must not leave a previous run available to a reader that requires live answers.
    for (const family of [...FAMILIES, MATERIAL_TEXTS]) {
      rmSync(pathOf(this.live, family), { force: true });
      rmSync(pathOf(this.rejected, family), { force: true });
    }
    const run = await capture();
    let accepted = false;
    try {
      accepted = acceptRun(this.committed, run, check);
    } finally {
      // CI uploads the directory on failure. Readers must never pick up the failed run.
      writeRecords(accepted ? this.live : this.rejected, run);
    }
  }
}

function writeRecords(directory, { records, texts }) {
  mkdirSync(directory, { recursive: true });
  if (texts) writeFileSync(pathOf(directory, MATERIAL_TEXTS), `${JSON.stringify(texts)}\n`);
  for (const family of FAMILIES) {
    if (records[family])
      writeFileSync(pathOf(directory, family), `${JSON.stringify(records[family], null, 1)}\n`);
  }
}

function acceptRun(file, { records, faults, summary }, check) {
  for (const fault of faults) console.error(`[godot-probes] ${fault}`);
  if (faults.length > 0) process.exitCode = 1;
  const committed =
    (check || !records.materials) && existsSync(file)
      ? readJson(file, { checkingFullSweep: Boolean(records.materials) })
      : undefined;
  const text = renderAnswersFile(records, committed);
  const outputs = [[file, text]];
  const options = { tool: 'godot-probes', summary };
  if (check) {
    const source = committed && answerSourceDifference(committed, JSON.parse(text));
    if (source)
      console.error(`[godot-probes] ${source} Regenerate the expected answers only in the CI image.`);
    return checkGenerated(outputs, { ...options, command: 'pnpm godot:probes' }) && faults.length === 0;
  }
  if (faults.length > 0) return false;
  writeGenerated(outputs, options);
  return true;
}
