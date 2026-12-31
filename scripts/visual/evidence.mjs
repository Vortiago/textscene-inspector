import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { PNG } from 'pngjs';
import { parseArgs } from '../godot-ref/capture-ours.mjs';
import { isDeclaredCameraPath, namedPaths } from '../godot-ref/ourCamera.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { readRasteriser } from '../showcase/browser.mjs';
import { checkCaptureFixtures } from './checkCaptureFixtures.mjs';
import { compareImages } from './imageDelta.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

function cleanRevision() {
  if (git('status', '--porcelain', '--untracked-files=normal'))
    throw new Error('Capture needs a clean worktree');
  return git('rev-parse', 'HEAD');
}

function buildHash(dist) {
  const assets = join(dist, 'assets');
  const files = readdirSync(assets, { recursive: true }).filter((name) => /\.(js|css)$/.test(name));
  if (!files.some((name) => name.endsWith('.js')))
    throw new Error(`Expected a JavaScript bundle in ${assets}, found ${files.length} CSS files only`);
  return sha256(
    files
      .sort()
      .map((name) => sha256(readFileSync(join(assets, name))))
      .join('')
  );
}

function validateArgs(argv) {
  const [fixture] = argv;
  if (
    fixture?.startsWith('--') ||
    !fixture?.endsWith('.tscn') ||
    /[?#%\\]/.test(fixture) ||
    fixture.split('/').some((part) => !part || part === '..' || part === '.')
  ) {
    throw new Error(`Expected a relative fixture ID ending in .tscn, got ${JSON.stringify(fixture)}`);
  }
  for (let i = 1; i < argv.length; i++) {
    const flag = argv[i];
    if (!['--set', '--call'].includes(flag) && argv.indexOf(flag) !== i) {
      throw new Error(`Duplicate capture option ${flag}`);
    }
    if (['--frame', '--2d', '--collisions'].includes(flag)) continue;
    if (flag === '--scene-camera' && (!argv[i + 1] || argv[i + 1].startsWith('--'))) continue;
    if (
      !['--camera', '--look-at', '--scene-camera', '--set', '--call'].includes(flag) ||
      !argv[++i] ||
      argv[i].startsWith('--')
    ) {
      throw new Error(`Invalid capture option ${flag}`);
    }
  }
}

/** `compare states` needs one camera for both states, so the opening fit ends before the first write. */
export function withOpeningCamera(options) {
  if (!options.frame || options.hostCalls.length === 0) return options;
  return { ...options, framesWrites: false, hostCalls: [{ settle: true }, ...options.hostCalls] };
}

export function evidenceSettings(argv, options, resolvedPath, sceneText) {
  const expected = parseArgs(argv);
  for (const key of [
    'fixture',
    'frame',
    'canvas2D',
    'camera',
    'lookAt',
    'sceneCamera',
    'showCollisions',
    'hostCalls',
  ]) {
    if (!isDeepStrictEqual(expected[key], options[key]))
      throw new Error(`Target harness disagrees on ${key}`);
  }
  const { frame, canvas2D, camera, lookAt, sceneCamera, showCollisions, hostCalls } = options;
  if ([canvas2D, frame, camera, sceneCamera].filter(Boolean).length > 1) {
    throw new Error('Choose only one camera mode');
  }
  let view = 'editor';
  if (canvas2D) view = '2d';
  if (frame) view = 'frame';
  if (sceneCamera) {
    // The parity harness falls back to the first camera or the editor when the requested path is absent.
    if (
      typeof resolvedPath !== 'string' ||
      !resolvedPath ||
      (sceneText !== undefined && !isDeclaredCameraPath(sceneText, resolvedPath)) ||
      (sceneCamera !== true &&
        sceneCamera !== resolvedPath &&
        !namedPaths(sceneCamera).includes(resolvedPath.split('/').slice(1).join('/')))
    ) {
      throw new Error(`Scene camera unavailable: ${sceneCamera}`);
    }
    view = { sceneCamera: resolvedPath };
  }
  // JSON writes negative zero as zero, so replay must compare both as the same pose.
  const coordinate = (value) => (value === 0 ? 0 : value);
  if (camera) {
    view = { position: camera.map(coordinate), lookAt: (lookAt ?? [0, 0, 0]).map(coordinate) };
    if (isDeepStrictEqual(view.position, view.lookAt)) throw new Error('Camera position equals its target');
  }
  return {
    fixture: options.fixture,
    camera: view,
    state: { showCollisions, hostCalls },
  };
}

function validFreeCamera(view) {
  return (
    Array.isArray(view?.transform) &&
    view.transform.length === 12 &&
    view.transform.every(Number.isFinite) &&
    Number.isFinite(view.fov)
  );
}

function injectedCamera(sceneText, text) {
  // The target writes a rounded Transform3D and supplies its own default FOV.
  const source = sceneText.trimEnd();
  const appended = text.slice(source.length);
  const values = /^transform = Transform3D\(([^)]+)\)$/m.exec(appended)?.[1].split(',');
  const transform = values?.map((value) => (value.trim() ? Number(value) : NaN));
  const fov = Number(/^fov = (\S+)$/m.exec(appended)?.[1]);
  if (!text.startsWith(source) || !validFreeCamera({ transform, fov })) {
    throw new Error(
      `Expected an injected free camera transform and FOV, got transform=[${transform ?? 'missing'}], fov=${fov}, original scene prefix=${text.startsWith(source)}`
    );
  }
  return { transform, fov };
}

export function targetFixtureUrl(harness, baseUrl, fixture) {
  // Older harnesses pass literal paths to URL, so a plus stays '+' in the observed response.
  const path = harness.fixtureFileUrl ? harness.fixtureFileUrl(fixture) : '/fixtures/' + fixture;
  return new URL(path, baseUrl).href;
}

export async function captureWithCamera(browser, url, sceneText, capture) {
  // Observe what the target actually serves, including harnesses that predate evidence capture.
  const responses = [];
  const observe = (context) =>
    context.on('response', (response) => {
      if (response.url() === url) responses.push(response.text().catch(() => null));
    });
  browser.on('context', observe);
  try {
    const bytes = await capture();
    const bodies = await Promise.all(responses);
    const [text] = bodies;
    if (!text || bodies.some((body) => body !== text)) {
      const distinct = new Set(bodies.filter(Boolean)).size;
      throw new Error(
        `Expected a consistent free camera response for ${url}, got ${bodies.length} responses with ${distinct} distinct nonempty bodies`
      );
    }
    return { bytes, freeCamera: injectedCamera(sceneText, text) };
  } finally {
    browser.off('context', observe);
  }
}

function imageInfo(bytes) {
  const { width, height } = PNG.sync.read(bytes);
  return { width, height, sha256: sha256(bytes) };
}

async function driverInfo(browser) {
  const { renderer } = await readRasteriser(browser);
  // WebGL can omit the Mesa version that Chromium's GPU process includes in its ANGLE description.
  const session = await browser.newBrowserCDPSession();
  try {
    const { gpu } = await session.send('SystemInfo.getInfo');
    const glRenderer = gpu.auxAttributes?.glRenderer;
    if (!glRenderer) throw new Error(`Expected Chromium glRenderer, got ${glRenderer}`);
    return { renderer, glRenderer, driverVersion: gpu.devices[0]?.driverVersion || null };
  } finally {
    await session.detach();
  }
}

export function targetOptions(harness, argv) {
  const required = ['withParitySession', 'captureOursIn', 'parseArgs'];
  const missing = required.filter((name) => typeof harness[name] !== 'function');
  const options = missing.length ? null : harness.parseArgs(argv);
  if (options && !Array.isArray(options.hostCalls)) missing.push('hostCalls');
  if (missing.length) {
    throw new Error(`Expected ref:ours from bd8f735bd or newer, missing ${missing.join(', ')}`);
  }
  return options;
}

async function capture(dir, argv) {
  validateArgs(argv);
  const root = realpathSync(git('rev-parse', '--show-toplevel'));
  const output = join(realpathSync(dirname(resolve(dir))), basename(resolve(dir)));
  if ([root, realpathSync(REPO_ROOT)].some((tree) => output.startsWith(tree + sep)) || existsSync(output)) {
    throw new Error(`Expected a new directory outside both checkouts, got ${output}`);
  }
  const revision = cleanRevision();
  await checkCaptureFixtures([{ file: argv[0] }], root);
  // Load the target revision's harness so even a checkout predating this command can supply the picture.
  const load = (file) => import(pathToFileURL(join(root, 'scripts', file)).href);
  const harness = await load('godot-ref/capture-ours.mjs');
  const options = targetOptions(harness, argv);
  const { withParitySession, captureOursIn } = harness;
  const { CANVAS_CAPTURE, windowForCanvas, canvas2DViewportFor } = await load(
    'visual/preview/appContract.mjs'
  );
  const { sceneCameraPath } = await load('godot-ref/ourCamera.mjs');
  const viewport = options.canvas2D ? canvas2DViewportFor(null) : windowForCanvas(CANVAS_CAPTURE);
  delete process.env.VISUAL_SKIP_BUILD;
  await withParitySession(async (browser, url) => {
    const dist = join(root, 'apps/textscene-web/dist');
    const fixture = readFileSync(join(dist, 'fixtures', options.fixture));
    const sceneText = options.sceneCamera || options.camera ? fixture.toString() : undefined;
    const resolvedPath = options.sceneCamera ? sceneCameraPath(sceneText, options.sceneCamera) : null;
    const inputs = evidenceSettings(argv, options, resolvedPath, sceneText);
    if (options.camera) options.lookAt = inputs.camera.lookAt;
    const fixtureSha256 = sha256(fixture);
    const take = () => captureOursIn(browser, url, withOpeningCamera(options));
    const { bytes, ...camera } = options.camera
      ? await captureWithCamera(browser, targetFixtureUrl(harness, url, options.fixture), sceneText, take)
      : { bytes: await take() };
    const manifest = {
      revision,
      buildSha256: buildHash(dist),
      fixtureSha256,
      argv,
      ...inputs,
      ...camera,
      viewport,
      chromium: browser.version(),
      ...(await driverInfo(browser)),
      image: imageInfo(bytes),
    };
    if (cleanRevision() !== revision) throw new Error('Revision changed during capture');
    mkdirSync(output);
    writeFileSync(join(output, 'capture.png'), bytes);
    writeFileSync(join(output, 'capture.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(output);
  });
}

function readCapture(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, 'capture.json'), 'utf8'));
  const bytes = readFileSync(join(dir, 'capture.png'));
  const { revision, buildSha256, argv, image, state, ...common } = manifest;
  const { fixtureSha256, chromium, renderer, glRenderer, driverVersion, viewport, freeCamera, ...view } =
    common;
  function check(field, value, valid, expected) {
    if (!valid) throw new Error(`${dir}: expected ${field} ${expected}, got ${JSON.stringify(value)}`);
  }
  check('argv', argv, Array.isArray(argv), 'to be an array');
  validateArgs(argv);
  check('revision', revision, /^[a-f0-9]{40}$/.test(revision), 'to be a full commit ID');
  for (const [field, value] of Object.entries({ buildSha256, fixtureSha256 })) {
    check(field, value, /^[a-f0-9]{64}$/.test(value), 'to be a SHA-256 digest');
  }
  for (const key of ['width', 'height']) {
    const value = viewport?.[key];
    check(`viewport.${key}`, value, Number.isSafeInteger(value) && value > 0, 'to be a positive integer');
  }
  for (const [field, value] of Object.entries({ chromium, renderer, glRenderer, driverVersion })) {
    if (field === 'driverVersion' && value === null) continue;
    check(field, value, typeof value === 'string' && value.trim(), 'to be a nonempty string');
  }
  const settings = evidenceSettings(argv, parseArgs(argv), view.camera?.sceneCamera);
  if (settings.camera.position) {
    check('freeCamera', freeCamera, validFreeCamera(freeCamera), 'to contain a transform and FOV');
  } else {
    check('freeCamera', freeCamera, freeCamera === undefined, 'to be absent');
  }
  const recorded = { ...view, state };
  for (const field of new Set([...Object.keys(settings), ...Object.keys(recorded)])) {
    check(
      field,
      recorded[field],
      isDeepStrictEqual(settings[field], recorded[field]),
      JSON.stringify(settings[field])
    );
  }
  if (!isDeepStrictEqual(image, imageInfo(bytes))) throw new Error(`Image mismatch in ${dir}`);
  return { revision, buildSha256, common, state, bytes };
}

export function compareCaptures(kind, left, right) {
  if (!['states', 'revisions'].includes(kind))
    throw new Error(`Expected states or revisions, got ${JSON.stringify(kind)}`);
  const a = readCapture(left);
  const b = readCapture(right);
  for (const [key, value] of Object.entries(a.common)) {
    if (!isDeepStrictEqual(value, b.common[key])) {
      throw new Error(`Expected ${key} ${JSON.stringify(value)}, got ${JSON.stringify(b.common[key])}`);
    }
  }
  const sameRevision = a.revision === b.revision;
  const sameBuild = a.buildSha256 === b.buildSha256;
  const sameState = isDeepStrictEqual(a.state, b.state);
  if (kind === 'states') {
    if (!sameRevision || !sameBuild || sameState)
      throw new Error('States require one revision and build with different settings');
  } else if (sameRevision || sameBuild || !sameState) {
    throw new Error('Before/after requires different revisions and builds with identical settings');
  }
  const delta = compareImages(a.bytes, b.bytes);
  if (delta.sizeMismatch) throw new Error('Canvas sizes differ');
  return {
    kind,
    revisions: [a.revision, b.revision],
    states: [a.state, b.state],
    changedPixels: delta.changedPixels,
  };
}

if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === realpathSync(import.meta.filename)
) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'capture' && args.length >= 2) await capture(args[0], args.slice(1));
    else if (command === 'compare' && args.length === 3)
      console.log(JSON.stringify(compareCaptures(...args), null, 2));
    else throw new Error('Use capture DIR FIXTURE [flags] or compare revisions|states LEFT_DIR RIGHT_DIR');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
