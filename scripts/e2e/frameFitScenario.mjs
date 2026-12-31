import { PNG } from 'pngjs';
import { captureOursIn } from '../godot-ref/capture-ours.mjs';
import { settledFrame } from '../visual/previewServer.mjs';
import { FRAME_ON_OPEN_STORAGE_KEY } from '../visual/preview/appContract.mjs';
import { awaitInputShown, expandAllTreeRows, selectOutlinerNode } from './outliner.mjs';
import { openFixture, shootStill } from './openFixture.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { INSTANCE_CLICK_FIXTURE, redPixels } from './instanceClickScenario.mjs';

// The fixture's two boxes span 3 units across and 1 up, so the root is wider than it is tall.
const FRAMED = 'Root';
/** With the widest dock, a canvas about 0.4 as wide as it is tall. */
const TALL_VIEWPORT = { width: 1280, height: 1800 };
const WIDEST_DOCK_PX = 560;
/** Wide enough to hold a framed box, whose near corner a squarer canvas cuts. */
const WIDE_CANVAS = { width: 1280, height: 640 };
export const FRAME_ON_OPEN_FIXTURE = 'unit-frame-on-open.tscn';
// The fit timers end at 1,100 ms, so a frame on open has landed by then.
const FRAME_ON_OPEN_SETTLE_MS = 1500;

/* global window */ // An init script runs in the browser.
const setStorage = ([key, value]) => window.localStorage.setItem(key, value);

/** The span of red across the canvas, as fractions of its width, or null for no red pixel. */
function redSpan(buffer, width) {
  const { red, minX, maxX } = redPixels(buffer);
  return red.length === 0 ? null : { left: minX / width, right: (maxX + 1) / width };
}

async function runOrthographicFocus(browser, baseUrl) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: INSTANCE_CLICK_FIXTURE,
    label: 'frame fit orthographic',
    viewport: TALL_VIEWPORT,
    initScripts: [[setStorage, ['tsi.dockWidth', String(WIDEST_DOCK_PX)]]],
  });
  await settledFrame(page, canvas);
  await expandAllTreeRows(page);
  await selectOutlinerNode(page, FRAMED);
  const box = await canvas.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('Numpad5');
  await awaitInputShown(page);
  await page.keyboard.press('f');
  await awaitInputShown(page);
  const span = redSpan(await shootStill(page, canvas), box.width);
  await context.close();
  return { span, aspect: box.width / box.height, diagnostics };
}

async function openedSpan(browser, baseUrl, isFramedOnOpen) {
  const { context, page, canvas, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: FRAME_ON_OPEN_FIXTURE,
    label: `frame fit open ${isFramedOnOpen ? 'framed' : 'unframed'}`,
    initScripts: [[setStorage, [FRAME_ON_OPEN_STORAGE_KEY, String(isFramedOnOpen)]]],
  });
  await settledFrame(page, canvas);
  await page.waitForTimeout(FRAME_ON_OPEN_SETTLE_MS);
  const { width } = await canvas.boundingBox();
  const span = redSpan(await shootStill(page, canvas), width);
  await context.close();
  return { span, diagnostics };
}

/** The capture of `ref:diff --frame`. Its write puts the box on the other side of the origin. */
async function writtenSpan(browser, baseUrl) {
  const buffer = await captureOursIn(browser, baseUrl, {
    fixture: FRAME_ON_OPEN_FIXTURE,
    canvas: WIDE_CANVAS,
    frame: true,
    hostCalls: [{ settle: true }, { path: 'Far', property: 'position', text: 'Vector3(-6, 0, 0)' }],
  });
  return redSpan(buffer, PNG.sync.read(buffer).width);
}

export async function runFrameFitScenario(browser, baseUrl) {
  return {
    orthographic: await runOrthographicFocus(browser, baseUrl),
    unframed: await openedSpan(browser, baseUrl, false),
    framed: await openedSpan(browser, baseUrl, true),
    writtenSpan: await writtenSpan(browser, baseUrl),
  };
}

// A cut box runs to the edge but for its anti-aliased last pixel, about 0.003 of this width.
const EDGE_FRACTION = 0.02;

/** How far the red span's middle sits from the canvas middle, as a fraction of the width. 1 for no red. */
const offCentre = (span) => (span ? Math.abs((span.left + span.right) / 2 - 0.5) : 1);
// A frame centres the box. Godot's fixed orbit leaves it 6 units to the side.
const CENTRED_FRACTION = 0.05;
// Uncut on the wide canvas, the box sits 0.051 off the middle: perspective enlarges its near corner.
const WIDE_CENTRED_FRACTION = 0.06;

/** Records the scenario's claims on `gate`. */
export function checkFrameFit(gate, { orthographic, unframed, framed, writtenSpan }) {
  checkDiagnostics(gate, '[frame fit orthographic]', orthographic.diagnostics);
  checkDiagnostics(gate, '[frame fit open unframed]', unframed.diagnostics);
  checkDiagnostics(gate, '[frame fit open framed]', framed.diagnostics);
  const { span } = orthographic;
  gate.check(
    !!span && span.left > EDGE_FRACTION && span.right < 1 - EDGE_FRACTION,
    `[frame fit] F in an orthographic view of aspect ${orthographic.aspect.toFixed(2)} cut ${FRAMED} at the ` +
      `canvas edge: red from ${span?.left} to ${span?.right} of the width`
  );
  gate.check(
    offCentre(framed.span) < CENTRED_FRACTION,
    `[frame fit] frame on open left the box ${offCentre(framed.span)} of the width off the middle`
  );
  gate.check(
    offCentre(writtenSpan) < WIDE_CENTRED_FRACTION,
    `[frame fit] the capture's fit after a write left the box ${offCentre(writtenSpan)} of the width off the middle`
  );
  gate.check(
    offCentre(unframed.span) >= CENTRED_FRACTION,
    `[frame fit] the box sat in the middle at Godot's fixed orbit too, so the frame on open check proves nothing`
  );
}

export function measureFrameFit({ orthographic, unframed, framed, writtenSpan }) {
  return (
    `frame fit  orthographic aspect=${orthographic.aspect.toFixed(2)} span=${JSON.stringify(orthographic.span)} | ` +
    `open unframed=${JSON.stringify(unframed.span)} framed=${JSON.stringify(framed.span)} ` +
    `after a write=${JSON.stringify(writtenSpan)}`
  );
}
