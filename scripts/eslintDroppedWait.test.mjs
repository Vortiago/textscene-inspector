import { describe, expect, it } from 'vitest';
import { reportedByRule } from './eslintGuardHarness.mjs';

const RULE = 'no-restricted-syntax';
const SCENARIO = 'scripts/e2e/clickTravelScenario.mjs';
const DRIVER = 'scripts/vscode/driveScene.mjs';
const WAIT_TEST = 'scripts/visual/previewServer.test.mjs';

describe('the dropped wait guard', () => {
  it.each([
    ['a settle that answers why the canvas never settled', 'await settleCanvas(page, canvas);', SCENARIO],
    ['an ink poll that ends at its timeout', 'await pollInk(page, isDone);', DRIVER],
    ['a wait that answers false at its deadline', 'await waitForSizedCanvas(frame, 20_000);', DRIVER],
  ])('refuses %s, with its answer dropped', async (_wait, code, file) => {
    expect(await reportedByRule(RULE, code, file)).toEqual([RULE]);
  });

  it.each([
    'const { buffer, reason } = await settleCanvas(page, canvas);',
    'async function painted() { return await pollInk(page, isDone); }',
    'if (!(await waitForSizedCanvas(frame, 20_000))) throw new Error(reason);',
    'await settledFrame(page, canvas);',
  ])('accepts an answer that is read, and a wait that throws: %s', async (code) => {
    expect(await reportedByRule(RULE, code, SCENARIO)).toEqual([]);
  });

  it('leaves a test alone, which reads what the wait did to its page', async () => {
    expect(await reportedByRule(RULE, 'await settleCanvas(page, canvas);', WAIT_TEST)).toEqual([]);
  });

  it('keeps the fixed input wait guard in the scenarios, whose block matches both', async () => {
    expect(await reportedByRule(RULE, 'await page.waitForTimeout(SELECT_SETTLE_MS);', SCENARIO)).toEqual([
      RULE,
    ]);
  });
});
