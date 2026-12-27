import { CANVAS_CAPTURE } from '../visual/preview/appContract.mjs';
import { checkNavigation, checkResize, sizeText } from '../visual/freshFrame/freshFrame.mjs';
import { freshResizeFrame, freshViews, openLiveView } from '../visual/freshFrame/liveView.mjs';
import { checkResizeDraw, resizeHistory } from './resizeHistory.mjs';
import { captureOursIn, withParitySession } from './capture-ours.mjs';
import { diffOne, keepMismatch } from './diff.mjs';

/** Each a different aspect from the default canvas. */
export const VIEW_SIZES = [
  { width: 640, height: 360 },
  { width: 480, height: 640 },
];

/** `Node3DEditorViewport::Cursor()`, which opens every scene, as `godotEditorCamera.ts` holds it. */
const OPENING = { xRot: 0.5, yRot: -0.5, distance: 4 };

/** Steep, and short of the pi/2 that Godot clamps `x_rot` to. */
const ABOVE_X_ROT = 1.2;

const VIEW_ANGLES = [
  { name: 'side', xRot: OPENING.xRot, yRot: OPENING.yRot + Math.PI / 2 },
  { name: 'behind', xRot: OPENING.xRot, yRot: OPENING.yRot + Math.PI },
  { name: 'above', xRot: ABOVE_X_ROT, yRot: OPENING.yRot },
];

/** node_3d_editor_plugin.cpp:664, about the origin. */
function orbitPosition({ xRot, yRot }) {
  return [
    -Math.cos(xRot) * Math.sin(yRot) * OPENING.distance,
    Math.sin(xRot) * OPENING.distance,
    Math.cos(xRot) * Math.cos(yRot) * OPENING.distance,
  ];
}

/** A view with no camera draws through the editor camera, as a plain `ref:diff` does. */
export const VIEWS = [
  { canvas: CANVAS_CAPTURE, camera: null },
  ...VIEW_SIZES.map((canvas) => ({ name: sizeText(canvas), canvas, camera: null })),
  ...VIEW_ANGLES.map((angle) => ({ name: angle.name, canvas: CANVAS_CAPTURE, camera: orbitPosition(angle) })),
];

/** A 2D scene diffs its project frame alone, as Godot sizes that frame itself. One browser serves all. */
export function diffViews(target, args, { session = withParitySession, ...deps } = {}) {
  return session((browser, baseUrl) =>
    diffViewsIn(target, args, {
      capture: (capture) => captureOursIn(browser, baseUrl, capture),
      checkLive: (scene, onMismatch) => checkFreshFrames(browser, baseUrl, scene, onMismatch),
      rebuild: (scene, sizes) => freshResizeFrame(browser, baseUrl, scene, sizes),
      ...deps,
    })
  );
}

async function diffViewsIn(target, args, { checkLive, rebuild, save = keepMismatch, ...deps }) {
  const [opening, ...others] = VIEWS;
  const first = await diffOne(target, { ...args, ...opening }, deps);
  if (first.mode !== '3d' && first.mode !== '2d') {
    const mode = first.mode ?? 'a mode Godot did not report';
    return [first, { label: target.label, failed: `--views needs a 2D or 3D scene, got ${mode}` }];
  }
  const rows = [first];
  if (first.mode === '3d') {
    for (const view of others) rows.push(await diffView(target, args, view, deps));
  }
  const mismatches = [];
  const scene = {
    fixture: target.fixtureName,
    hostCalls: args.hostCalls,
    mode: first.mode,
    showCollisions: Boolean(args.collisions),
    storedDepthRead: args.storedDepthRead,
  };
  let checks;
  try {
    checks = await checkLive(scene, (pair) => mismatches.push(pair));
  } catch (error) {
    return [...rows, { label: `${target.label} fresh frames`, failed: error.message.split('\n')[0] }];
  }
  for (const pair of mismatches) {
    if (args.keep) {
      try {
        await save(target.label, pair, deps.outDir);
      } catch (error) {
        rows.push({ label: `${target.label} save ${pair.check}`, failed: error.message.split('\n')[0] });
      }
    }
    if (pair.diff && pair.sizes && first.mode === '3d') {
      const replay = await replayResize(target, args, pair, deps);
      rows.push(...replay.rows);
      if (replay.history) {
        const result = await checkedRebuild(checks, pair, replay.history, rebuild(scene, pair.sizes));
        checks = result.checks;
        if (result.failed)
          rows.push({ label: `${target.label} rebuild ${pair.check}`, failed: result.failed });
      }
    }
  }
  return [
    ...rows,
    ...checks.map(({ check, ...freshFrame }) => ({ label: `${target.label} ${check}`, freshFrame })),
  ];
}

// A failed rebuild leaves the direct-open difference in the report alongside the failure.
export async function checkedRebuild(checks, pair, history, drawing) {
  try {
    const frame = await drawing;
    const updated = checks.map((check) =>
      check.check === pair.check ? checkResizeDraw(check, history, frame, pair.live) : check
    );
    return { checks: updated };
  } catch (error) {
    return { checks, failed: error.message.split('\n')[0] };
  }
}

// Both runs pin the viewport so only the sequence of sizes differs, even with project stretch settings.
async function replayResize(target, args, { sizes, fresh, live }, deps) {
  const canvas = sizes.at(-1);
  const frames = [];
  const replay = (name, priorSizes, frame) =>
    diffView(
      target,
      { ...args, mode: '3d', priorSizes },
      { name: `${name}-${sizeText(canvas)}`, canvas, camera: null },
      { ...deps, capture: async () => frame, onFrames: (pair) => frames.push(pair) }
    );
  const rows = [await replay('pinned', [], fresh), await replay('live', sizes.slice(0, -1), live)];
  return { rows, history: resizeHistory(...frames) };
}

/** A view that cannot render is a `failed` row under its own label, so the other views stand. */
async function diffView(target, args, { name, canvas, camera }, deps) {
  const label = `${target.label}@${name}`;
  try {
    return await diffOne({ ...target, label }, { ...args, canvas, camera }, deps);
  } catch (error) {
    return { label, failed: error.message.split('\n')[0] };
  }
}

function checkFreshFrames(browser, baseUrl, scene, onMismatch) {
  return checkLiveAgainstFresh(
    freshViews(browser, baseUrl, scene, CANVAS_CAPTURE),
    () => openLiveView(browser, baseUrl, scene, CANVAS_CAPTURE),
    onMismatch
  );
}

/** Checks the view `openLive` opens against the frames of `fresh` after a move of the editor and a resize. */
export async function checkLiveAgainstFresh(fresh, openLive, onMismatch) {
  // Before the live view opens: a visible view draws every frame, so a heavy scene beside it loads 5x slower.
  const freshAfterReset = await fresh.afterReset();
  const freshAtSize = await fresh.at(VIEW_SIZES[0]);
  const view = await openLive();
  try {
    // Resize first: a 2D Fit leaves the view off the one a fresh view opens at.
    const resizes = await checkResize(view, VIEW_SIZES[0], freshAtSize, onMismatch);
    return [await checkNavigation(view, freshAfterReset, onMismatch), ...resizes];
  } finally {
    await view.close();
  }
}
