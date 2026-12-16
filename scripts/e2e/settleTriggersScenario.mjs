import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../visual/previewServer.mjs';
import { diffMask } from '../vscode/pixels.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { openFixture, shootCanvas } from './openFixture.mjs';

/** A shader floor, a decal texture and two suns: each trigger below has something to change. */
export const SETTLE_TRIGGERS_FIXTURE = 'unit-spatial-shader-decal.tscn';
const SWAPPED_FIXTURE = { file: 'unit-box-mesh.tscn', label: 'Box Mesh' };
const FIXTURE_TEXT = readFileSync(join(REPO_ROOT, 'scenes/fixtures', SETTLE_TRIGGERS_FIXTURE), 'utf8');
const LIGHT_LINE =
  'transform = Transform3D(0.866025, -0.25, 0.433013, 0, 0.866025, 0.5, -0.5, -0.433013, 0.75, 0, 5, 0)';
const BRIGHTER_LIGHT = FIXTURE_TEXT.replace(LIGHT_LINE, `${LIGHT_LINE}\nlight_energy = 3.0`);
/** A new shader text compiles the floor's program again. */
const NEW_SHADER = BRIGHTER_LIGHT.replace(
  'ALBEDO = vec3(0.214041, 0.214041, 0.214041);',
  'ALBEDO = vec3(0.5, 0.2, 0.1);'
);
const DECAL_TEXTURE = 'res://textures/checkerboard.svg';
const REPLACEMENT_TEXTURE = join(REPO_ROOT, 'scenes/fixtures/textures/albedo-red.svg');
/** A second shot this long after the settled one, so a frame that corrects it later shows. */
const STILL_MS = 1500;
/** The compositor's anti-aliased edges may move a few pixels between two shots of one drawing. */
export const MAX_CHANGED_PIXELS = 50;
const RESIZED = { width: 1000, height: 700 };
const BACKGROUND_MS = 1000;

/* global window */
// These globals exist only in the browser that runs the `page.evaluate` callback.

/** The text an editor sends on each keystroke. */
function editText(page, text) {
  return page.evaluate((source) => window.textscene.scene.setSource(source), text);
}

function uploadTexture(page) {
  const bytes = [...readFileSync(REPLACEMENT_TEXTURE)];
  return page.evaluate(
    ([path, content]) =>
      window.textscene.uploadResource(path, new File([new Uint8Array(content)], path.split('/').at(-1))),
    [DECAL_TEXTURE, bytes]
  );
}

/** Another tab in front hides the page, as a host's tab switch does, then the page shows again. */
async function hideAndShow(page) {
  const other = await page.context().newPage();
  await other.bringToFront();
  await other.waitForTimeout(BACKGROUND_MS);
  await other.close();
  await page.bringToFront();
}

async function swapScene(page) {
  await page.keyboard.press('Control+K');
  const palette = page.getByRole('dialog', { name: 'Open or switch scene' });
  await palette.getByLabel('Filter built-in scenes').fill(SWAPPED_FIXTURE.label);
  await palette.getByText(SWAPPED_FIXTURE.label, { exact: true }).click();
  // The app writes the opened scene into the URL with no navigation.
  await page.waitForFunction(
    (fixture) => new URL(window.location.href).searchParams.get('fixture') === fixture,
    SWAPPED_FIXTURE.file
  );
}

/** In order: each starts from the view the one before settled on. */
export const TRIGGERS = [
  { name: 'resize', apply: (page) => page.setViewportSize(RESIZED) },
  { name: 'text edit', apply: (page) => editText(page, BRIGHTER_LIGHT) },
  { name: 'shader recompile', apply: (page) => editText(page, NEW_SHADER) },
  { name: 'texture edit', apply: uploadTexture },
  { name: 'visibility change', apply: hideAndShow, isViewKept: true },
  { name: 'scene swap', apply: swapScene },
];

/** The pixels a later frame changes in the settled shot after each trigger, as a settle means whole. */
export async function runSettleTriggersScenario(browser, baseUrl) {
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: SETTLE_TRIGGERS_FIXTURE,
    label: 'settle triggers',
  });
  try {
    let shot = await shootCanvas(page, 'settle triggers');
    const changed = {};
    const unmoved = [];
    for (const { name, apply, isViewKept } of TRIGGERS) {
      await apply(page);
      const settledShot = await shootCanvas(page, `settle triggers, ${name}`);
      // A trigger that left the view as it was proves nothing about its settle.
      if (!isViewKept && settledShot.equals(shot)) unmoved.push(name);
      await page.waitForTimeout(STILL_MS);
      shot = await shootCanvas(page, `settle triggers, ${name}`);
      changed[name] = diffMask(settledShot, shot).diffPixels;
    }
    return { changed, unmoved, diagnostics };
  } finally {
    await context.close();
  }
}

export function checkSettleTriggers(gate, { changed, unmoved, diagnostics }) {
  for (const name of unmoved) gate.check(false, `[settle triggers] ${name}: the view did not change`);
  for (const [name, pixels] of Object.entries(changed))
    gate.check(
      pixels <= MAX_CHANGED_PIXELS,
      `[settle triggers] ${name}: a frame after the settled one changed ${pixels} px, ` +
        `expected at most ${MAX_CHANGED_PIXELS}`
    );
  checkDiagnostics(gate, '[settle triggers]', diagnostics);
}

export const measureSettleTriggers = ({ changed }) =>
  `settle triggers  ${Object.entries(changed)
    .map(([name, pixels]) => `${name}=${pixels}`)
    .join(' ')} px`;
