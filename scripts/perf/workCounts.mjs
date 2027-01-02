import { inspect, isDeepStrictEqual } from 'node:util';

/** Cells: step, CPU ms, GPU ms, draws, runs. A row with no runs holds only a late GPU result, so it goes. */
export function parseWorkCounts({ drawCalls, sceneRenders, programs, rows, geometry }, pointSteps = []) {
  const steps = {};
  for (const [step, , , stepDrawCalls, runsText] of rows) {
    const runs = parseCount(runsText, `${step} runs`);
    if (runs === 0) continue;
    const calls = parseCount(stepDrawCalls, `${step} draws`);
    steps[step] = { drawCalls: calls, runs };
    if (calls && pointSteps.includes(step)) {
      const row = geometry?.find(([label]) => label === step);
      steps[step].points = parseCount(row?.[3], `${step} points`);
    }
  }
  return {
    drawCalls: parseCount(drawCalls, 'draws total'),
    sceneRenders: parseCount(sceneRenders, 'scene renders'),
    programs: parseCount(programs, 'programs'),
    steps,
  };
}

/** A sweep across the view edge draws more while a light is in view, so only these counts hold steady. */
export function renderCountsOf({ sceneRenders }) {
  return { sceneRenders };
}

function countMismatch(views, frames, label, counts) {
  if (!views.length || views.some((view) => view.stall || view.frames !== frames)) {
    return `incomplete ${label} recording`;
  }
  for (const [key, wanted] of Object.entries(counts)) {
    const total = views.reduce((sum, view) => sum + view.timings?.[key], 0);
    if (total !== wanted) return `expected ${key} = ${wanted}, got ${total}`;
  }
  return null;
}

// Several node builds can share one linked program.
export function nodeBuildMismatch(views, frames, pass) {
  const mismatch = countMismatch(views, frames, 'node build', {});
  if (mismatch) return mismatch;
  for (const view of views) {
    const row = view.resources?.nodeBuilds?.find((entry) => entry.pass === pass);
    if (!row || !(row.materials > 0)) return `missing ${pass} node builds`;
    if (row.builds !== row.materials)
      return `expected one ${pass} node build per material, got ${row.builds} for ${row.materials}`;
  }
  return null;
}

/** One atlas draw can write one or both attachments without changing the draw count. */
export function atlasMismatch(views, frames, { depth, colour, stationaryCasters }) {
  return countMismatch(views, frames, 'shadow atlas', {
    depthOnlyShadowPassesPerFrame: depth,
    colourShadowPassesPerFrame: colour,
    ...(stationaryCasters !== undefined && {
      shadowObjectsPerFrame: stationaryCasters,
      shadowRecordUploadsPerFrame: 0,
      shadowRecordBytesPerFrame: 0,
    }),
  });
}

function validSize({ width, height }) {
  return [width, height].every((value) => Number.isSafeInteger(value) && value > 0);
}

function validBlit(blit, callsPerFrame) {
  if (!blit || !Number.isFinite(callsPerFrame) || callsPerFrame <= 0) return false;
  const { colour, depth, stencil } = blit;
  return (
    validSize(blit) &&
    [colour, depth, stencil].every((value) => typeof value === 'boolean') &&
    (colour || depth || stencil)
  );
}

// A depth resolve can share the colour blit without adding a call.
/** @canonical Count WebGL blits and the pixels requested for each attachment per frame */
export function blitWork(draws, problem = Error) {
  const work = {
    blitCallsPerFrame: 0,
    colourBlitPixelsPerFrame: 0,
    depthBlitPixelsPerFrame: 0,
    stencilBlitPixelsPerFrame: 0,
  };
  for (const draw of draws) {
    if (!draw || typeof draw !== 'object' || Array.isArray(draw))
      throw problem(`expected a draw row object, got ${inspect(draw)}`);
    const { blit, callsPerFrame } = draw;
    if (blit === undefined) continue;
    if (!validBlit(blit, callsPerFrame))
      throw problem(
        `expected a blit with positive integer dimensions, attachment flags and positive callsPerFrame, got ${inspect(draw)}`
      );
    const pixels = blit.width * blit.height * callsPerFrame;
    work.blitCallsPerFrame += callsPerFrame;
    if (blit.colour) work.colourBlitPixelsPerFrame += pixels;
    if (blit.depth) work.depthBlitPixelsPerFrame += pixels;
    if (blit.stencil) work.stencilBlitPixelsPerFrame += pixels;
  }
  return work;
}

export function blitMismatch(views, frames, expected) {
  const mismatch = countMismatch(views, frames, 'blit', {});
  if (mismatch) return mismatch;
  for (const { step, regions } of expected) {
    if (regions === undefined) continue;
    const { maxCalls, maxFraction } = regions ?? {};
    if (
      !Number.isSafeInteger(maxCalls) ||
      maxCalls <= 0 ||
      !Number.isFinite(maxFraction) ||
      maxFraction <= 0 ||
      maxFraction > 1
    )
      return `invalid blit budget in ${step}`;
  }
  for (const [index, { draws, device }] of views.entries()) {
    if (!Array.isArray(draws) || !device?.canvas || !validSize(device.canvas))
      return 'incomplete blit recording';
    const { width, height } = device.canvas;
    const budgets = expected.map(({ step, regions, ...buffers }) => ({
      step,
      regions,
      buffers,
      calls: 0,
      pixels: 0,
    }));
    for (const row of draws) {
      if (!row || typeof row !== 'object' || row.blit === null) return 'incomplete blit recording';
      const { blit, callsPerFrame, step } = row;
      if (blit === undefined) continue;
      const { width: w, height: h, ...attachments } = blit;
      const budget = budgets.find(
        (entry) => entry.step === step && isDeepStrictEqual(attachments, entry.buffers)
      );
      if (
        !budget ||
        !validBlit(blit, callsPerFrame) ||
        w > width ||
        h > height ||
        (!budget.regions && (w !== width || h !== height || callsPerFrame !== 1))
      )
        return `view ${index + 1} unexpected blit in ${step}: ${JSON.stringify(blit)}, ${callsPerFrame} calls/frame`;
      // A moving region can have a different size on each frame, with a fraction of a call in each row.
      budget.calls += callsPerFrame;
      budget.pixels += w * h * callsPerFrame;
    }
    for (const { step, regions, calls, pixels } of budgets) {
      if (!calls) return `view ${index + 1} missing blit in ${step}`;
      const { maxCalls, maxFraction } = regions ?? { maxCalls: 1, maxFraction: 1 };
      const maxPixels = Math.floor(width * height * maxFraction);
      if (calls > maxCalls || pixels > maxPixels)
        return `view ${index + 1} blit in ${step}: ${calls}/${maxCalls} calls, ${pixels}/${maxPixels} pixels`;
    }
  }
  return null;
}

/** A skipped pass also draws nothing. Require the visible maps to be present on every frame. */
export function positionalShadowMismatch(views, frames, expected) {
  return countMismatch(views, frames, 'positional shadow', {
    positionalShadowUpdatesPerFrame: 0,
    tightShadowUpdatesPerFrame: 0,
    positionalShadowReusesPerFrame: expected,
  });
}

// A second collection or a missing pass in a single frame changes the unrounded mean.
export function spatialPassMismatch(views, frames, { reads, packs }) {
  return countMismatch(views, frames, 'shader scene', {
    spatialSceneReadsPerFrame: reads,
    spatialBlockPacksPerFrame: packs,
  });
}

/** A moving camera still tests every static box. A single rewrite must survive averaging. */
export function staticSceneMismatch(views, frames, boxes) {
  const mismatch = countMismatch(views, frames, 'scene cull', {
    worldTransformsPerFrame: 0,
    boundsUpdatesPerFrame: 0,
    boundsTestedPerFrame: boxes,
    boundsInViewPerFrame: boxes,
  });
  if (mismatch) return mismatch;
  // The canvas can update the whole scene before the world pass and leave its counters at zero.
  for (const step of ['World transforms', 'Camera cull']) {
    const runs = views.reduce(
      (sum, view) => sum + (view.timings.steps?.find((s) => s.step === step)?.runsPerFrame ?? 0),
      0
    );
    if (runs !== 1) return `expected one ${step} pass per frame, got ${runs}`;
  }
  return null;
}

// Async advances can fall between timed steps. Check the unrounded counts even on a budget update.
export function particleWorkMismatch(views, frames, expected) {
  if (!views.length || views.some((view) => view.stall || view.frames !== frames)) {
    return 'incomplete particle recording';
  }
  for (const key of ['particleStepsPerFrame', 'particleReadbacksPerFrame']) {
    const total = views.reduce((sum, view) => sum + view.timings?.[key], 0);
    if (!Number.isFinite(total) || (expected === 'idle' ? total !== 0 : total <= 0)) {
      return `expected ${expected} GPU particles, got ${key} = ${total}`;
    }
  }
  return null;
}

function parseCount(text, cell) {
  const count = Number.parseFloat(text);
  if (!Number.isFinite(count)) {
    throw new Error(`expected a number in the ${cell}, got "${text}"`);
  }
  return count;
}

/**
 * Each count of `measured` over its count in `budget`, as `overruns`, and each count under it, as
 * `slack`. A step that one side does not list counts zero there.
 */
export function compareToBudget(measured, budget) {
  const measuredCounts = labelledCounts(measured);
  const budgetCounts = labelledCounts(budget);
  const overruns = [];
  const slack = [];
  for (const label of new Set([...measuredCounts.keys(), ...budgetCounts.keys()])) {
    const value = measuredCounts.get(label) ?? 0;
    const limit = budgetCounts.get(label) ?? 0;
    const line = `${label}: ${value}, budget ${limit}`;
    if (value > limit) overruns.push(line);
    else if (value < limit) slack.push(line);
  }
  return { overruns, slack };
}

/** Every count of `work` under the label a report names it by. */
function labelledCounts({ drawCalls, sceneRenders, programs, reactCommits, steps }) {
  const counts = new Map([
    ['draw calls', drawCalls ?? 0],
    ['scene renders', sceneRenders],
    ['programs', programs ?? 0],
    ['React commits', reactCommits ?? 0],
  ]);
  for (const [step, { drawCalls: stepDrawCalls, runs, points }] of Object.entries(steps ?? {})) {
    counts.set(`${step} draw calls`, stepDrawCalls);
    counts.set(`${step} runs`, runs);
    if (points !== undefined) counts.set(`${step} points`, points);
  }
  return counts;
}
