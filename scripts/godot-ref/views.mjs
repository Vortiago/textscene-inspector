import { CANVAS_CAPTURE } from '../visual/preview/appContract.mjs';
import { previewPort, withPreviewBrowser } from '../visual/previewServer.mjs';
import { checkOrbit, checkResize, sizeText } from '../visual/freshFrame/freshFrame.mjs';
import { captureFresh, openLiveView } from '../visual/freshFrame/liveView.mjs';
import { launchGodotComparisonBrowser } from '../showcase/browser.mjs';
import { diffOne } from './diff.mjs';

/** Each a different aspect from the default canvas. */
export const VIEW_SIZES = [
  { width: 640, height: 360 },
  { width: 480, height: 640 },
];

/** The cursor Godot's editor opens a scene at, as `godotEditorCamera.ts` holds it. */
const OPENING = { xRot: 0.5, yRot: -0.5 };
const ORBIT_DISTANCE = 4;

const VIEW_ANGLES = [
  { name: 'side', xRot: OPENING.xRot, yRot: OPENING.yRot + Math.PI / 2 },
  { name: 'behind', xRot: OPENING.xRot, yRot: OPENING.yRot + Math.PI },
  { name: 'above', xRot: 1.2, yRot: OPENING.yRot },
];

/** node_3d_editor_plugin.cpp:664, about the origin. */
function orbitPosition({ xRot, yRot }) {
  return [
    -Math.cos(xRot) * Math.sin(yRot) * ORBIT_DISTANCE,
    Math.sin(xRot) * ORBIT_DISTANCE,
    Math.cos(xRot) * Math.cos(yRot) * ORBIT_DISTANCE,
  ];
}

/** A view with no camera draws through the editor camera, as a plain `ref:diff` does. */
export const VIEWS = [
  { canvas: CANVAS_CAPTURE, camera: null },
  ...VIEW_SIZES.map((canvas) => ({ name: sizeText(canvas), canvas, camera: null })),
  ...VIEW_ANGLES.map((angle) => ({ name: angle.name, canvas: CANVAS_CAPTURE, camera: orbitPosition(angle) })),
];

export async function diffViews(target, args, { checkLive = checkFreshFrames, ...deps } = {}) {
  const [opening, ...others] = VIEWS;
  const first = await diffOne(target, { ...args, ...opening }, deps);
  if (first.mode !== '3d') {
    return [
      first,
      { label: target.label, failed: `--views needs a 3D scene, got one that renders in ${first.mode}` },
    ];
  }
  const rows = [first];
  for (const { name, canvas, camera } of others) {
    rows.push(
      await diffOne({ ...target, label: `${target.label}@${name}` }, { ...args, canvas, camera }, deps)
    );
  }
  try {
    const checks = await checkLive(target.fixtureName);
    return [
      ...rows,
      ...checks.map(({ check, ...freshFrame }) => ({ label: `${target.label} ${check}`, freshFrame })),
    ];
  } catch (error) {
    return [...rows, { label: `${target.label} fresh frames`, failed: error.message.split('\n')[0] }];
  }
}

function checkFreshFrames(fixture) {
  return withPreviewBrowser(
    { ...previewPort('parity'), launchBrowser: launchGodotComparisonBrowser },
    async (browser, baseUrl) => {
      const view = await openLiveView(browser, baseUrl, fixture, CANVAS_CAPTURE);
      try {
        const orbit = await checkOrbit(view);
        const fresh = (canvas) => captureFresh(browser, baseUrl, fixture, canvas);
        return [orbit, ...(await checkResize(view, VIEW_SIZES[0], fresh))];
      } finally {
        await view.close();
      }
    }
  );
}
