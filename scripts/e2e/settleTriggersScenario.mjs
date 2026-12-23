import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  REPO_ROOT,
  findCanvas,
  installStyle,
  paintedOutChromeCss,
  sceneStillLoading,
  targetShooter,
  viewStillDrawing,
} from '../visual/previewServer.mjs';
import {
  FRAME_ON_OPEN_STORAGE_KEY,
  LOADING_SCREEN_TESTID,
  UPDATE_BADGE_TESTID,
} from '../visual/preview/appContract.mjs';
import { diffMask } from '../vscode/pixels.mjs';
import { checkDiagnostics } from './diagnostics.mjs';
import { slowPageFrames } from './framePacingScenario.mjs';
import { openFixture, shootCanvas } from './openFixture.mjs';

/** A shader floor, a decal texture and two suns: each trigger below has something to change. */
export const SETTLE_TRIGGERS_FIXTURE = 'unit-spatial-shader-decal.tscn';
const SWAPPED_FIXTURE = { file: 'unit-box-mesh.tscn', label: 'Box Mesh' };
/** Its fog draws another picture in each of the 16 frames after the first whole one. */
const FOGGED_FIXTURE = { file: 'unit-volumetric-fog-shadow.tscn', label: 'Volumetric Fog Shadow' };
/** A frame of the converging fog moves a channel by 1 or 2 of 255, under the default of `diffMask`. */
const FOG_THRESHOLD = 0;
const FIXTURE_TEXT = readFileSync(join(REPO_ROOT, 'scenes/fixtures', SETTLE_TRIGGERS_FIXTURE), 'utf8');
const LIGHT_LINE =
  'transform = Transform3D(0.866025, -0.25, 0.433013, 0, 0.866025, 0.5, -0.5, -0.433013, 0.75, 0, 5, 0)';
const BRIGHTER_LIGHT = FIXTURE_TEXT.replace(LIGHT_LINE, `${LIGHT_LINE}\nlight_energy = 3.0`);
/** A new shader text compiles the floor's program again. */
const NEW_SHADER = BRIGHTER_LIGHT.replace(
  'ALBEDO = vec3(0.214041, 0.214041, 0.214041);',
  'ALBEDO = vec3(0.5, 0.2, 0.1);'
);
/** A textured box far to the side: its texture load ends in a settle that fits the camera to it. */
const FAR_BOX = `${FIXTURE_TEXT.replace(
  '[sub_resource type="PlaneMesh"',
  '[ext_resource type="Texture2D" path="res://textures/decal-checker.png" id="3_far"]\n\n' +
    '[sub_resource type="BoxMesh" id="BoxMesh_far"]\n\n' +
    '[sub_resource type="StandardMaterial3D" id="Material_far"]\nalbedo_texture = ExtResource("3_far")\n\n' +
    '[sub_resource type="PlaneMesh"'
)}
[node name="FarBox" type="MeshInstance3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 14, 0.5, 0)
mesh = SubResource("BoxMesh_far")
surface_material_override/0 = SubResource("Material_far")
`;
const DECAL_TEXTURE = 'res://textures/checkerboard.svg';
const REFLECTED_TEXTURE = 'res://textures/checkerboard-8px.svg';
/** The camera looks through the back of a quad at a mirror, so only the probe's capture shows its texture. */
const PROBED_WALL = `[gd_scene format=3]

[ext_resource type="Texture2D" path="${REFLECTED_TEXTURE}" id="1_wall"]

[sub_resource type="QuadMesh" id="QuadMesh_wall"]
size = Vector2(12, 12)

[sub_resource type="StandardMaterial3D" id="Material_wall"]
shading_mode = 0
albedo_texture = ExtResource("1_wall")

[sub_resource type="SphereMesh" id="SphereMesh_mirror"]
radius = 2.0
height = 4.0

[sub_resource type="StandardMaterial3D" id="Material_mirror"]
metallic = 1.0
roughness = 0.0

[sub_resource type="Environment" id="Environment_plain"]
background_mode = 1
background_color = Color(0.1, 0.1, 0.1, 1)

[node name="Root" type="Node3D"]

[node name="WorldEnvironment" type="WorldEnvironment" parent="."]
environment = SubResource("Environment_plain")

[node name="Wall" type="MeshInstance3D" parent="."]
transform = Transform3D(-1, 0, 0, 0, 1, 0, 0, 0, -1, 0, 0, 5)
mesh = SubResource("QuadMesh_wall")
surface_material_override/0 = SubResource("Material_wall")

[node name="Mirror" type="MeshInstance3D" parent="."]
mesh = SubResource("SphereMesh_mirror")
surface_material_override/0 = SubResource("Material_mirror")

[node name="Probe" type="ReflectionProbe" parent="."]
size = Vector3(20, 20, 20)
`;
const REPLACEMENT_TEXTURE = join(REPO_ROOT, 'scenes/fixtures/textures/albedo-red.svg');
/** The frames of a convergence then outlast a shot, so a shot too early shows on a fast host too. */
const CONVERGING_FRAME_MS = 100;
/** A second shot this long after the settled one, so a frame that corrects it later shows. */
const STILL_MS = 1500;
/** The compositor's anti-aliased edges may move a few pixels between two shots of one drawing. */
export const MAX_CHANGED_PIXELS = 50;
/** A shot of the view alone. The loading card over it would count as a changed picture. */
const VIEW_ALONE_CSS =
  paintedOutChromeCss({ canvas2D: false }) +
  [LOADING_SCREEN_TESTID, UPDATE_BADGE_TESTID]
    .map((testid) => `[data-testid="${testid}"]{visibility:hidden !important}`)
    .join('');
const RESIZED = { width: 1000, height: 700 };
const BACKGROUND_MS = 1000;

/* global window, requestAnimationFrame */
// These globals exist only in the browser that runs the `page.evaluate` callback.

/** The text an editor sends on each keystroke. */
function editText(page, text) {
  return page.evaluate((source) => window.textscene.scene.setSource(source), text);
}

function replaceTexture(page, texture) {
  const bytes = [...readFileSync(REPLACEMENT_TEXTURE)];
  return page.evaluate(
    ([path, content]) =>
      window.textscene.uploadResource(path, new File([new Uint8Array(content)], path.split('/').at(-1))),
    [texture, bytes]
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

async function swapScene(page, { file, label }) {
  await page.keyboard.press('Control+K');
  const palette = page.getByRole('dialog', { name: 'Open or switch scene' });
  await palette.getByLabel('Filter built-in scenes').fill(label);
  await palette.getByText(label, { exact: true }).click();
  // The app writes the opened scene into the URL with no navigation.
  await page.waitForFunction(
    (fixture) => new URL(window.location.href).searchParams.get('fixture') === fixture,
    file
  );
}

/** Slows the frames of this trigger and the later ones, whose views converge. */
async function swapToFog(page) {
  await page.evaluate(slowPageFrames, CONVERGING_FRAME_MS);
  await swapScene(page, FOGGED_FIXTURE);
}

/** Frame on open is on, so each opened scene fits its camera once it settles. */
function frameOnOpen(key) {
  window.localStorage.setItem(key, 'true');
}

/** Two animation frames: a resize observer or a visibility change has reported to the page by then. */
const nextFrames = (page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

/** The canvas the moment its status says settled and drawn, as a host's capture reads it. */
async function shootSettled(page, label) {
  await nextFrames(page);
  const reason = (await sceneStillLoading(page)) ?? (await viewStillDrawing(page));
  if (reason) throw new Error(`[${label}] the view never settled: ${reason}`);
  const { canvas, reason: canvasReason } = await findCanvas(page);
  if (canvasReason) throw new Error(`[${label}] ${canvasReason}`);
  // Not `canvas.screenshot()`: it waits for page frames, in which a view that settled too early catches up.
  return targetShooter(canvas).shoot();
}

/** In order: each starts from the view the one before settled on. */
export const TRIGGERS = [
  { name: 'fit on settle', apply: (page) => editText(page, FAR_BOX) },
  { name: 'resize', apply: (page) => page.setViewportSize(RESIZED) },
  { name: 'text edit', apply: (page) => editText(page, BRIGHTER_LIGHT) },
  { name: 'shader recompile', apply: (page) => editText(page, NEW_SHADER) },
  { name: 'texture edit', apply: (page) => replaceTexture(page, DECAL_TEXTURE) },
  { name: 'visibility change', apply: hideAndShow, isViewKept: true },
  { name: 'scene swap', apply: (page) => swapScene(page, SWAPPED_FIXTURE) },
  { name: 'volumetric fog', apply: swapToFog, threshold: FOG_THRESHOLD },
  { name: 'reflection probe', apply: (page) => editText(page, PROBED_WALL) },
  { name: 'reflected texture edit', apply: (page) => replaceTexture(page, REFLECTED_TEXTURE) },
];

/** The pixels a later frame changes in the settled shot after each trigger, as a settle means whole. */
export async function runSettleTriggersScenario(browser, baseUrl) {
  const { context, page, diagnostics } = await openFixture(browser, baseUrl, {
    fixture: SETTLE_TRIGGERS_FIXTURE,
    label: 'settle triggers',
    initScripts: [
      [frameOnOpen, FRAME_ON_OPEN_STORAGE_KEY],
      [installStyle, VIEW_ALONE_CSS],
    ],
  });
  try {
    let shot = await shootCanvas(page, 'settle triggers, open');
    const changed = {};
    const unmoved = [];
    for (const { name, apply, isViewKept, threshold } of TRIGGERS) {
      await apply(page);
      const settledShot = await shootSettled(page, `settle triggers, ${name}`);
      // A trigger that left the view as it was proves nothing about its settle.
      if (!isViewKept && settledShot.equals(shot)) unmoved.push(name);
      await page.waitForTimeout(STILL_MS);
      shot = await shootCanvas(page, `settle triggers, ${name}`);
      changed[name] = diffMask(settledShot, shot, threshold).diffPixels;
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
