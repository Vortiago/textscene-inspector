import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { renderAnswersFile } from './answerDigest.mjs';
import { AnswerFiles } from './answerFiles.mjs';

const LIVE = { requireLive: true };
const CHECK = { check: true };
const godot = '4.6.3-stable (official)';
const adapter = 'llvmpipe (LLVM 20.1.2, 256 bits)';

function capture() {
  const source = 'float probe(float a) { return a; }';
  const entry = { source, inputs: [['00000000']], results: [['00000000']] };
  return {
    records: {
      probes: { godot, adapter, probes: { identity: entry } },
      random: { godot, adapter, probes: {} },
      operators: { godot, cases: {} },
      corpus: { godot, cases: {} },
      expressions: { godot, cases: {} },
      heads: { godot, cases: {} },
      materials: { godot, cases: {}, verdicts: {} },
    },
    texts: {},
    faults: [],
  };
}

function checkout() {
  const dir = mkdtempSync(join(tmpdir(), 'shader-answers-'));
  const exitCode = process.exitCode;
  onTestFinished(() => {
    process.exitCode = exitCode;
    rmSync(dir, { recursive: true, force: true });
  });
  const files = new AnswerFiles(dir);
  writeFileSync(files.committed, renderAnswersFile(capture().records));
  return files;
}

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

describe('publishing a Godot probe run', () => {
  it('can regenerate the full file even if its previous contents are invalid', async () => {
    const files = checkout();
    writeFileSync(files.committed, 'interrupted write');
    await files.record(capture, { check: false });
    expect(files.read(LIVE).answers.probes.probes).toEqual(capture().records.probes.probes);
  });

  it('reports malformed committed JSON as stale after a full sweep and preserves both files', async () => {
    const files = checkout();
    const broken = '<<<<<<< branch';
    writeFileSync(files.committed, broken);
    await files.record(capture, CHECK);
    expect(process.exitCode).toBe(1);
    expect(readFileSync(files.committed, 'utf8')).toBe(broken);
    expect(readJson(join(files.rejected, 'probes.json'))).toEqual(capture().records.probes);
  });

  it('names the damaged file when a partial sweep needs its material answers', async () => {
    const files = checkout();
    const skipped = capture();
    delete skipped.records.materials;
    delete skipped.texts;
    writeFileSync(files.committed, '<<<<<<< branch');
    await expect(files.record(() => skipped, CHECK)).rejects.toThrow(files.committed);
  });

  it('publishes the checked families, including the material sweep', async () => {
    const files = checkout();
    await files.record(capture, CHECK);
    const { answers } = files.read({ ...LIVE, requireMaterials: true });
    expect(answers.probes.probes).toEqual(capture().records.probes.probes);
    expect(answers.materials).toEqual(capture().records.materials);
    expect(files.materialTexts()).toEqual({});
  });

  it('keeps a one-bit failure for diagnosis without exposing it or a previous run as live', async () => {
    const files = checkout();
    const committed = readJson(files.committed);
    await files.record(capture, CHECK);
    const stale = capture();
    stale.records.probes.probes.identity.results = [['80000000']];
    await files.record(() => stale, CHECK);
    expect(process.exitCode).toBe(1);
    expect(readJson(files.committed)).toEqual(committed);
    expect(readJson(join(files.rejected, 'probes.json'))).toEqual(stale.records.probes);
    expect(files.read({ requireLive: false })).toEqual({ committed });
    expect(() => files.read(LIVE)).toThrow(/missing probes/);
    expect(() => files.materialTexts()).toThrow(/material texts/);
  });

  it('rejects a changed adapter even with identical result bits', async () => {
    const files = checkout();
    const other = capture();
    other.records.probes.adapter = 'llvmpipe (LLVM 22.1.8, 256 bits)';
    other.records.random.adapter = other.records.probes.adapter;
    await files.record(() => other, CHECK);
    expect(process.exitCode).toBe(1);
    expect(() => files.read(LIVE)).toThrow(/missing probes/);
  });

  it('rejects a printer fault even when every recorded digest matches', async () => {
    const files = checkout();
    await files.record(() => ({ ...capture(), faults: ['printed result differs'] }), CHECK);
    expect(process.exitCode).toBe(1);
    expect(() => files.read(LIVE)).toThrow(/missing probes/);
  });

  it('does not regenerate committed data from a run with a printer fault', async () => {
    const files = checkout();
    const previous = readJson(files.committed);
    const run = capture();
    run.records.heads.cases.new = { verdict: 'accept' };
    run.faults.push('lowered result differs');
    await files.record(() => run, { check: false });
    expect(process.exitCode).toBe(1);
    expect(readJson(files.committed)).toEqual(previous);
    expect(() => files.read(LIVE)).toThrow(/missing probes/);
  });

  it('invalidates the previous run if Godot stops before generating records', async () => {
    const files = checkout();
    await files.record(capture, CHECK);
    const stopped = () => {
      throw new Error('Godot stopped');
    };
    await expect(files.record(stopped, CHECK)).rejects.toThrow('Godot stopped');
    expect(() => files.read(LIVE)).toThrow(/missing probes/);
  });

  it('publishes only the six required families after a run that skips materials', async () => {
    const files = checkout();
    await files.record(capture, CHECK);
    const skipped = capture();
    delete skipped.records.materials;
    delete skipped.texts;
    await files.record(() => skipped, CHECK);
    expect(files.read(LIVE).answers.materials).toBeUndefined();
    expect(() => files.read({ ...LIVE, requireMaterials: true })).toThrow(/missing materials/);
    expect(() => files.materialTexts()).toThrow(/material texts/);
  });
});

describe('reading downloaded answers', () => {
  it('needs the texts alongside a material sweep and explains how to rebuild them', async () => {
    const files = checkout();
    await files.record(capture, CHECK);
    rmSync(join(files.live, 'material-texts.json'));
    expect(() => files.read({ ...LIVE, requireMaterials: true })).toThrow(
      /missing material-texts.*pnpm godot:probes --check.*CI image/
    );
    expect(() => files.materialTexts()).toThrow(/material texts.*pnpm godot:probes --check/);
  });

  it('refuses a null material record even if the text file is present', async () => {
    const files = checkout();
    await files.record(capture, CHECK);
    writeFileSync(join(files.live, 'materials.json'), 'null');
    expect(() => files.read({ ...LIVE, requireMaterials: true })).toThrow(/materials\.json.*null/);
  });

  it('refuses a partial download even when smoke tests are allowed', async () => {
    const files = checkout();
    await files.record(capture, CHECK);
    rmSync(join(files.live, 'operators.json'));
    expect(() => files.read({ requireLive: false })).toThrow(/missing operators.*pnpm godot:probes --check/);
  });

  it('detects a changed verdict after the records were checked', async () => {
    const files = checkout();
    await files.record(capture, CHECK);
    const path = join(files.live, 'heads.json');
    writeFileSync(path, JSON.stringify({ godot, cases: { extra: 'refused' } }));
    expect(() => files.read(LIVE)).toThrow(/Digests differ for heads.*pnpm godot:probes --check/);
  });

  it('rejects an intact set of matching digests from a different renderer', async () => {
    const files = checkout();
    await files.record(capture, CHECK);
    for (const family of ['probes', 'random']) {
      const path = join(files.live, `${family}.json`);
      writeFileSync(path, JSON.stringify({ ...readJson(path), adapter: 'other' }));
    }
    expect(() => files.read(LIVE)).toThrow(/LLVM 20\.1\.2.*other.*pnpm godot:probes --check.*CI image/);
  });
});
