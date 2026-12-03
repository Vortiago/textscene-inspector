import { CANVAS_CAPTURE } from '../visual/preview/appContract.mjs';
import { checkNavigation, checkResize, sizeText } from '../visual/freshFrame/freshFrame.mjs';
import { freshViews, openLiveView } from '../visual/freshFrame/liveView.mjs';
import { captureOursIn, withParitySession } from './capture-ours.mjs';
import { diffOne } from './diff.mjs';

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
      checkLive: (scene) => checkFreshFrames(browser, baseUrl, scene),
      ...deps,
    })
  );
}

async function diffViewsIn(target, args, { checkLive, ...deps }) {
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
  try {
    const checks = await checkLive({
      fixture: target.fixtureName,
      hostCalls: args.hostCalls,
      mode: first.mode,
      showCollisions: Boolean(args.collisions),
      litSurface: args.litSurface,
      canvasItem: args.canvasItem,
      storedDepthRead: args.storedDepthRead,
    });
    return [
      ...rows,
      ...checks.map(({ check, ...freshFrame }) => ({ label: `${target.label} ${check}`, freshFrame })),
    ];
  } catch (error) {
    return [...rows, { label: `${target.label} fresh frames`, failed: error.message.split('\n')[0] }];
  }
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

async function checkFreshFrames(browser, baseUrl, scene) {
  const view = await openLiveView(browser, baseUrl, scene, CANVAS_CAPTURE);
  try {
    const fresh = freshViews(browser, baseUrl, scene, CANVAS_CAPTURE);
    // Resize first: a 2D Fit leaves the view off the one a fresh view opens at.
    const resizes = await checkResize(view, VIEW_SIZES[0], fresh);
    return [await checkNavigation(view, fresh), ...resizes];
  } finally {
    await view.close();
  }
}
