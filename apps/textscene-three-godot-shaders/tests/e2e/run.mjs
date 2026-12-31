#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import {
  eachAtOnce,
  requireGodotVersion,
  runGodotScript,
} from '../../../../scripts/godot-probes/godotRun.mjs';
import { withConsumerPage, writeJobSummary } from '../consumer.mjs';
import { compareImages, TOLERANCE_STEPS } from './compareImages.mjs';
import { CANVAS_MAIN_SCRIPT, canvasProjectFiles, parseCanvasOutput } from './godotCanvasScenes.mjs';
import { CANVAS_SCENES } from './canvasScenes.mjs';
import { MAIN_SCRIPT, parseShowcaseOutput, showcaseProjectFiles } from './godotShowcases.mjs';
import { SHOWCASES } from './showcases.mjs';
import { ALL_SCENES, DRAWN_SCENES } from './drawnScenes.mjs';
import { MESH_MAIN_SCRIPT, meshProjectFiles, parseMeshOutput } from './godotMeshScenes.mjs';
import { godotRuns } from './godotViewports.mjs';
import { FAULT_SCENES, MESH_SCENES } from './meshScenes.mjs';
import { parseSkyOutput, SKY_MAIN_SCRIPT, skyProjectFiles } from './godotSkyScenes.mjs';
import { SKY_SCENES } from './skyScenes.mjs';
import { PARTICLE_SCENES } from './particleScenes.mjs';
import { README_MESH_SCENES, README_SKY_SCENES } from './readmeScenes.mjs';
import { RELEASE_SCENES } from './releaseScenes.mjs';
import { VOLUMETRIC_FOG_SCENES } from './volumetricFogScenes.mjs';
import { PARTICLES_MAIN_SCRIPT, parseParticleOutput, particleProjectFiles } from './godotParticleScenes.mjs';

/** Where the guide shows each showcase's two images. */
const SHOWCASE_DIR = join(import.meta.dirname, '../../guide/showcase');

const showcaseImage = (name, side) => join(SHOWCASE_DIR, `${name}-${side}.png`);

/** The text after `--scenes`: a run of only the scenes whose names hold it, to iterate on a few. */
const flagAt = process.argv.indexOf('--scenes');
const sceneFilter = flagAt === -1 ? undefined : process.argv[flagAt + 1];
const isSelected = (scene) => sceneFilter === undefined || scene.name.includes(sceneFilter);
const selected = (scenes) => scenes.filter(isSelected);

/** A start of one Godot run of `script` for each group of `scenes` Godot runs apart, none for no scene. */
const godotRunsOf = (scenes, script, projectFiles, parse) =>
  godotRuns(selected(scenes)).map(
    ({ scenes: group, options }) =>
      () =>
        runGodotScript(script, projectFiles(group), options).then(parse)
  );

/** Godot's image of each showcase and of each sky, mesh and canvas scene, by name. */
async function godotImages() {
  const showcases = selected(SHOWCASES);
  // A pool, not all at once: each run's limit counts its own work, and the Godots fit in memory.
  const runs = await eachAtOnce(
    [
      ...(showcases.length > 0
        ? [() => runGodotScript(MAIN_SCRIPT, showcaseProjectFiles(showcases)).then(parseShowcaseOutput)]
        : []),
      ...godotRunsOf(MESH_SCENES, MESH_MAIN_SCRIPT, meshProjectFiles, parseMeshOutput),
      ...godotRunsOf(RELEASE_SCENES, MESH_MAIN_SCRIPT, meshProjectFiles, parseMeshOutput),
      ...godotRunsOf(VOLUMETRIC_FOG_SCENES, MESH_MAIN_SCRIPT, meshProjectFiles, parseMeshOutput),
      ...godotRunsOf(SKY_SCENES, SKY_MAIN_SCRIPT, skyProjectFiles, parseSkyOutput),
      ...godotRunsOf(README_MESH_SCENES, MESH_MAIN_SCRIPT, meshProjectFiles, parseMeshOutput),
      ...godotRunsOf(README_SKY_SCENES, SKY_MAIN_SCRIPT, skyProjectFiles, parseSkyOutput),
      ...godotRunsOf(CANVAS_SCENES, CANVAS_MAIN_SCRIPT, canvasProjectFiles, parseCanvasOutput),
      ...godotRunsOf(PARTICLE_SCENES, PARTICLES_MAIN_SCRIPT, particleProjectFiles, parseParticleOutput),
    ],
    (run) => run()
  );
  for (const run of runs) requireGodotVersion(run.godot);
  return new Map(runs.flatMap((run) => [...run.images]));
}

async function drawnPixels(page, draw, spec) {
  const drawn = await page.evaluate(([value, name]) => globalThis[name](value), [spec, draw]);
  if (drawn.error) throw new Error(`${spec.name}: ${drawn.error}`);
  if (drawn.faults) throw new Error(`${spec.name}: ${drawn.faults[0].message}`);
  return Uint8Array.from(drawn.pixels);
}

/** These Forward+ scenes exercise the cluster in a vertex, fragment or fog density shader. */
function checksBothLayouts(spec, draw) {
  if (draw !== 'drawMesh' || (spec.renderingMethod ?? 'forward_plus') !== 'forward_plus') return false;
  const lights = spec.lights ?? [];
  const positional = lights.some(({ type }) => type === 'OmniLight3D' || type === 'SpotLight3D');
  return lights.length <= 32 && (positional || spec.volumetric !== undefined);
}

/** The page's image of each showcase and of each sky, mesh and canvas scene, by name. */
async function transpiledImages() {
  return withConsumerPage(
    { pageDir: join(import.meta.dirname, 'page'), module: 'e2ePage.js', harness: 'shaderEndToEnd' },
    async (page) => {
      const images = new Map();
      for (const { spec, draw } of DRAWN_SCENES.filter(({ spec }) => isSelected(spec))) {
        const pixels = await drawnPixels(page, draw, spec);
        if (checksBothLayouts(spec, draw)) {
          const packed = await drawnPixels(page, draw, { ...spec, fitsClusterMasks: true });
          const { maxSteps } = compareImages(pixels, packed);
          if (maxSteps) throw new Error(`${spec.name}: cluster layouts differ by ${maxSteps}/255`);
        }
        images.set(spec.name, pixels);
      }
      return images;
    }
  );
}

/** A failure for each fault scene that does not reach its material as a translator fault with its log. */
async function unreportedFaults(page) {
  const failures = [];
  for (const { log, ...spec } of FAULT_SCENES) {
    const drawn = await page.evaluate((value) => globalThis.drawMesh(value), spec);
    const fault = drawn.faults?.[0];
    if (fault?.name !== 'TranslatorFault' || !log.test(fault.log))
      failures.push(
        `${spec.name}: expected a translator fault with ${log}, got ${JSON.stringify(drawn.faults ?? drawn.error ?? 'pixels')}`
      );
    else console.log(`${spec.name}: translator fault, ${fault.log.split('\n')[0]}`);
  }
  return failures;
}

/** A failure for each variant of the canvas template whose program the GPU refuses, unlit or lit. */
async function unlinkedCanvasVariants(page) {
  const { linked, error } = await page.evaluate(() => globalThis.linkCanvasVariants());
  if (error) return [`canvas template: expected the default canvas shader to transpile, got ${error}`];
  const refused = linked.filter(({ faults }) => faults.length > 0);
  console.log(`canvas template: ${linked.length - refused.length} of ${linked.length} variants link`);
  return refused.map(
    ({ variant, useLighting, faults }) => `canvas ${variant}, lit ${useLighting}: ${faults[0].log}`
  );
}

async function textureSwapFailures(page) {
  try {
    await page.evaluate(() => globalThis.checkTextureSwap());
    console.log('One build across mipmap swaps. Live R, RG and RGBA reads preserved colour and alpha.');
    return [];
  } catch (error) {
    return [error.message];
  }
}

async function firstFrameFailures(page) {
  try {
    await page.evaluate(() => globalThis.checkFirstFrameRestore());
    console.log('The first post process drew the source after a context loss before the first bind.');
    return [];
  } catch (error) {
    return [error.message];
  }
}

/** The checks that run on the installed package outside the image comparisons. */
async function consumerFailures() {
  return withConsumerPage(
    { pageDir: join(import.meta.dirname, 'page'), module: 'e2ePage.js', harness: 'shaderEndToEnd' },
    async (page) => [
      ...(await unreportedFaults(page)),
      ...(await unlinkedCanvasVariants(page)),
      ...(await textureSwapFailures(page)),
      ...(await firstFrameFailures(page)),
    ]
  );
}

function writePng(path, { width, height }, pixels) {
  const png = new PNG({ width, height });
  png.data = Buffer.from(pixels);
  writeFileSync(path, PNG.sync.write(png));
}

/** Lavapipe rounds `exp` and `pow` one step apart with and without AVX, as `sky-fog-sun` shows on CI. */
const MACHINE_STEPS = 1;

/** Nothing when no byte moves more than a machine moves it: 2/255 is for Godot against the transpilation. */
function staleImage(path, pixels) {
  if (!existsSync(path)) return `${path} is missing`;
  const { maxSteps } = compareImages(PNG.sync.read(readFileSync(path)).data, pixels);
  return maxSteps <= MACHINE_STEPS ? undefined : `${path} differs from the render by up to ${maxSteps}/255`;
}

function resultTable(results) {
  const lines = results.map(
    ({ showcase, overTolerance, pixels, maxSteps, meanSteps }) =>
      `| \`${showcase.name}\` | ${pixels} | ${overTolerance} | ${maxSteps}/255 | ${meanSteps.toFixed(3)}/255 |`
  );
  return [
    `| Showcase | Pixels | Over ${TOLERANCE_STEPS}/255 | Max | Mean |`,
    '| --- | --- | --- | --- | --- |',
    ...lines,
  ].join('\n');
}

async function main() {
  const godot = await godotImages();
  const transpilation = await transpiledImages();
  const update = process.argv.includes('--update');
  if (update) mkdirSync(SHOWCASE_DIR, { recursive: true });
  const failures = [];
  const results = selected(ALL_SCENES).map((showcase) => {
    const ours = transpilation.get(showcase.name);
    const theirs = godot.get(showcase.name);
    if (!theirs) throw new Error(`expected Godot's image of showcase ${showcase.name}, found none`);
    const result = { showcase, ...compareImages(theirs, ours) };
    const knownPixels = showcase.knownPixels ?? 0;
    if (result.overTolerance > knownPixels)
      failures.push(
        `${showcase.name}: ${result.overTolerance} pixels over ${TOLERANCE_STEPS}/255, ${knownPixels} known`
      );
    for (const [side, pixels] of [
      ['godot', theirs],
      ['three', ours],
    ]) {
      if (update) writePng(showcaseImage(showcase.name, side), showcase, pixels);
      else {
        const stale = staleImage(showcaseImage(showcase.name, side), pixels);
        if (stale) failures.push(`${stale}: run pnpm test:shaders:e2e --update`);
      }
    }
    return result;
  });
  failures.push(...(await consumerFailures()));
  const table = resultTable(results);
  console.log(table);
  writeJobSummary(`## Shader showcases against Godot\n\n${table}\n`);
  for (const failure of failures) console.error(`[shader-e2e] ${failure}`);
  process.exitCode = failures.length === 0 ? 0 : 1;
}

await main();
