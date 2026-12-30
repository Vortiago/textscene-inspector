import { profiledViews } from '../perf/recordFrameProfile.mjs';
import { blitWork } from '../perf/workCounts.mjs';
import { installStyle, paintedOutChromeCss } from '../visual/previewServer.mjs';
import { diffMask, inkStats } from '../vscode/pixels.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { shootCanvas, SMALL_DESKTOP_WINDOW } from './openFixture.mjs';
import { openTimedFixture } from './performanceRunScenario.mjs';

// A single sample exercises the regions even on a driver that rounds partial MSAA resolves differently.
const fixture = 'perf-proximity-depth-one-sample.tscn';
const FRAMES = 2;

async function depthWork(page) {
  const views = await profiledViews(page, FRAMES, { draws: 'only' });
  const [view] = views;
  if (views.length !== 1 || view.stall || view.frames !== FRAMES || !Array.isArray(view.draws))
    throw new Error('Expected one complete recording of the depth copies');
  const { width, height } = view.device.canvas;
  const copies = view.draws.filter(({ step, blit }) => step === 'Back buffer copy' && blit?.depth);
  const { blitCallsPerFrame, depthBlitPixelsPerFrame } = blitWork(copies);
  return { width, height, calls: blitCallsPerFrame, pixels: depthBlitPixelsPerFrame };
}

/** A stage read needs the whole depth texture. Compare the same view before and during the read. */
export async function runProximityScenario(browser, baseUrl) {
  const { context, page, diagnostics } = await openTimedFixture(browser, baseUrl, {
    fixture,
    viewport: SMALL_DESKTOP_WINDOW,
  });
  try {
    await page.evaluate(installStyle, paintedOutChromeCss({ canvas2D: false }));
    const before = await shootCanvas(page, fixture);
    const regional = await depthWork(page);
    const end = await page.evaluateHandle(() => globalThis.textscene.effectStages());
    try {
      const full = await depthWork(page);
      const after = await shootCanvas(page, fixture);
      const difference = diffMask(before, after, 0).diffPixels;
      return { regional, full, difference, ink: inkStats(before), diagnostics };
    } finally {
      await end.evaluate(async (finish) => {
        await finish();
      });
    }
  } finally {
    await context.close();
  }
}

export function proximityProblem({ regional, full, difference }) {
  const area = regional.width * regional.height;
  if (!(regional.calls > 1 && regional.pixels > 0 && regional.pixels < area))
    return `Expected separate depth regions, got ${JSON.stringify(regional)}.`;
  if (
    full.width !== regional.width ||
    full.height !== regional.height ||
    full.calls !== 1 ||
    full.pixels !== area
  )
    return `Expected a full depth copy of the same view, got ${JSON.stringify(full)}.`;
  return difference === 0 ? null : `The two depth copies differ in ${difference} pixel(s).`;
}

export function checkProximity(gate, result) {
  checkDiagnostics(gate, fixture, result.diagnostics);
  gate.check(result.ink.inkPixels > 0, 'The proximity scene drew a solid colour');
  const problem = proximityProblem(result);
  gate.check(!problem, problem);
}
