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

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const pathOf = (directory, family) => join(directory, `${family}.json`);

export class AnswerFiles {
  constructor(directory) {
    this.committed = join(directory, 'godot-answers.json');
    this.live = join(directory, '.godot-answers');
    this.rejected = join(this.live, 'rejected');
  }

  read({ requireLive, requireMaterials }) {
    const committed = readJson(this.committed);
    const recorded = FAMILIES.filter((family) => existsSync(pathOf(this.live, family)));
    if (recorded.length === 0 && !requireLive && !requireMaterials) return { committed };
    const required = requireMaterials ? FAMILIES : REQUIRED;
    const missing = required.filter((family) => !recorded.includes(family));
    if (missing.length > 0) {
      throw new Error(
        `Expected live Godot answers in ${this.live}, missing ${missing.join(', ')}. Run \`pnpm test:shaders:ci\`.`
      );
    }
    const records = recorded.map((family) => [family, readJson(pathOf(this.live, family))]);
    const answers = canonicalAnswers(Object.fromEntries(records));
    const source = answerSourceDifference(committed, answers.probes);
    const stale = staleFamilies(answers, committed);
    if (source || stale.length > 0) {
      const mismatch = stale.length ? `Digests differ for ${stale.join(', ')}.` : undefined;
      const reason = [source, mismatch].filter(Boolean).join(' ');
      throw new Error(
        `Expected ${this.live} to match ${this.committed}. ${reason} Run \`pnpm test:shaders:ci\`.`
      );
    }
    return { committed, answers };
  }

  materialTexts() {
    const path = pathOf(this.live, MATERIAL_TEXTS);
    if (!existsSync(path)) throw new Error(`Expected Godot's material texts in ${path}, found none.`);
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
  const committed = (check || !records.materials) && existsSync(file) ? readJson(file) : undefined;
  const text = renderAnswersFile(records, committed);
  const outputs = [[file, text]];
  const options = { tool: 'godot-probes', summary };
  if (check) {
    const source = committed && answerSourceDifference(committed, JSON.parse(text));
    if (source) console.error(`[godot-probes] ${source}`);
    const command = source ? 'pnpm test:shaders:ci' : 'pnpm godot:probes';
    return checkGenerated(outputs, { ...options, command }) && faults.length === 0;
  }
  if (faults.length > 0) return false;
  writeGenerated(outputs, options);
  return true;
}
