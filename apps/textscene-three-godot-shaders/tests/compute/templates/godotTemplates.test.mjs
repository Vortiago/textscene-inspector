import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as compute from '../../../../../packages/textscene-core/src/shaders/compute/index.ts';
import { TEMPLATE_FILES } from '../../../../../packages/textscene-core/src/shaders/template/templateFiles.generated.ts';
import { caseHash } from '../../../../../scripts/godot-probes/compute/record.mjs';
import { runCaseWith } from '../consumer/page/caseRun.mjs';
import { compareCase } from '../compare.mjs';
import { inventoryPage, inventoryRow } from './inventory.mjs';
import { templateCases } from './templateCases.mjs';

const ANSWERS = JSON.parse(readFileSync(new URL('./godot-template-answers.json', import.meta.url), 'utf8'));

/** The case's run in this thread, or the error its dispatch threw. */
async function runOf(spec) {
  try {
    return await runCaseWith(compute, spec, (program, dispatch) =>
      compute.dispatchCompute(program, dispatch)
    );
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

const rows = [];
for (const spec of templateCases(compute, TEMPLATE_FILES)) {
  const answer = ANSWERS.cases[spec.name];
  if (answer?.hash !== caseHash(spec)) {
    rows.push({ name: spec.name, stale: true });
    continue;
  }
  const run = await runOf(spec);
  rows.push(inventoryRow(spec, answer, run, run.error ? undefined : compareCase(spec, answer, run)));
}

it("records every template variant against Godot's current answer", () => {
  expect(rows.filter((row) => row.stale).map((row) => row.name)).toEqual([]);
});

it('keeps the inventory page current', async () => {
  await expect(inventoryPage(rows, ANSWERS)).toMatchFileSnapshot('../../../guide/compute-templates.md');
});
