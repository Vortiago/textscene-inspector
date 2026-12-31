import { profiledViews } from '../perf/recordFrameProfile.mjs';
import { blitWork } from '../perf/workCounts.mjs';
import { installStyle, paintedOutChromeCss } from '../visual/previewServer.mjs';
import { applySceneWrites } from '../visual/sceneWrites.mjs';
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
  if (
    views.length !== 1 ||
    view.stall ||
    view.frames !== FRAMES ||
    view.blitsRecorded !== true ||
    !Array.isArray(view.draws) ||
    !view.draws.length
  )
    throw new Error('Expected one complete recording of the depth copies');
  const { width, height } = view.device.canvas;
  const groups = view.draws.filter(({ step }) => step === 'Back buffer copy');
  const { blitCallsPerFrame, depthBlitPixelsPerFrame } = blitWork(groups);
  return { width, height, groups: groups.length, calls: blitCallsPerFrame, pixels: depthBlitPixelsPerFrame };
}

async function fullCopies(page) {
  const end = await page.evaluateHandle(() => globalThis.textscene.effectStages());
  try {
    const full = await depthWork(page);
    const visible = await shootCanvas(page, fixture);
    // Keep the quad in the draw list while every vertex misses the frame.
    await applySceneWrites(page, [
      { path: 'Wide', property: 'visible', text: 'false' },
      { path: 'Facing', property: 'visible', text: 'false' },
      { path: 'Flat', property: 'position', text: 'Vector3(0, -50, 0)' },
      { path: 'Flat', property: 'extra_cull_margin', text: '60.0' },
    ]);
    const outside = await shootCanvas(page, fixture);
    const clippedFull = await depthWork(page);
    return { full, visible, outside, clippedFull };
  } finally {
    await end.evaluate(async (finish) => {
      await finish();
    });
  }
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
    const { full, visible, outside, clippedFull } = await fullCopies(page);
    const clipped = await depthWork(page);
    const after = await shootCanvas(page, fixture);
    const difference = diffMask(before, visible, 0).diffPixels;
    const clippedDifference = diffMask(outside, after, 0).diffPixels;
    return {
      regional,
      full,
      clippedFull,
      clipped,
      difference,
      clippedDifference,
      ink: inkStats(before),
      diagnostics,
    };
  } finally {
    await context.close();
  }
}

export function proximityProblem({ regional, full, clippedFull, clipped, difference, clippedDifference }) {
  const { width, height } = regional;
  const area = width * height;
  if (!(regional.calls > 1 && regional.pixels > 0 && regional.pixels < area))
    return `Expected separate depth regions, got ${JSON.stringify(regional)}.`;
  for (const copy of [full, clippedFull]) {
    if (copy.width !== width || copy.height !== height || copy.calls !== 1 || copy.pixels !== area)
      return `Expected a full depth copy of the same view, got ${JSON.stringify(copy)}.`;
  }
  if (
    clipped.width !== width ||
    clipped.height !== height ||
    clipped.calls !== 0 ||
    clipped.pixels !== 0 ||
    clipped.groups !== 0
  )
    return `Expected no copy for the clipped quad in the same view, got ${JSON.stringify(clipped)}.`;
  if (clippedDifference !== 0) return `The clipped quad changed ${clippedDifference} pixel(s).`;
  return difference === 0 ? null : `The two depth copies differ in ${difference} pixel(s).`;
}

export function checkProximity(gate, result) {
  checkDiagnostics(gate, fixture, result.diagnostics);
  gate.check(result.ink.inkPixels > 0, 'The proximity scene drew a solid colour');
  const problem = proximityProblem(result);
  gate.check(!problem, problem);
}
