import { describe, expect, it } from 'vitest';
import { reportedOn as reportedOnFile } from './eslintGuardHarness.mjs';

const SCENARIO = 'scripts/e2e/clickTravelScenario.mjs';

const reportedOn = (code) => reportedOnFile(code, SCENARIO);

describe('the fixed input wait guard', () => {
  it("refuses a fixed wait after an input, which a render worker's frame outlasts", async () => {
    expect(await reportedOn('await page.waitForTimeout(SELECT_SETTLE_MS);')).toEqual([
      'no-restricted-syntax',
    ]);
  });

  it('accepts awaitInputShown, and a fixed wait for another reason', async () => {
    const code = ['await awaitInputShown(page);', 'await page.waitForTimeout(80);'].join('\n');
    expect(await reportedOn(code)).toEqual([]);
  });

  it('leaves the helper itself alone', async () => {
    const code = 'await page.waitForTimeout(SELECT_SETTLE_MS);';
    expect(await reportedOnFile(code, 'scripts/e2e/outliner.mjs')).toEqual([]);
  });
});
