import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { PNG } from 'pngjs';
import { parseArgs } from '../godot-ref/capture-ours.mjs';
import { isDeclaredCameraPath } from '../godot-ref/ourCamera.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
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
  if (!files.some((name) => name.endsWith('.js'))) throw new Error('Missing web bundle');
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
    throw new Error('Expected a fixture ID');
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
        sceneCamera !== resolvedPath.split('/').slice(1).join('/'))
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

function imageInfo(bytes) {
  const { width, height } = PNG.sync.read(bytes);
  return { width, height, sha256: sha256(bytes) };
}

async function capture(dir, argv) {
  validateArgs(argv);
  const root = realpathSync(git('rev-parse', '--show-toplevel'));
  const output = join(realpathSync(dirname(resolve(dir))), basename(resolve(dir)));
  if ([root, REPO_ROOT].some((tree) => output.startsWith(tree + sep)) || existsSync(output)) {
    throw new Error('Choose a new directory outside the checkout');
  }
  const revision = cleanRevision();
  // Load the target revision's harness so even a checkout predating this command can supply the picture.
  const load = (file) => import(pathToFileURL(join(root, 'scripts', file)).href);
  const {
    withParitySession,
    captureOursIn,
    parseArgs: parseTarget,
  } = await load('godot-ref/capture-ours.mjs');
  const { CANVAS_CAPTURE, windowForCanvas, canvas2DViewportFor } = await load(
    'visual/preview/appContract.mjs'
  );
  const { sceneCameraPath } = await load('godot-ref/ourCamera.mjs');
  const options = parseTarget(argv);
  const viewport = options.canvas2D ? canvas2DViewportFor(null) : windowForCanvas(CANVAS_CAPTURE);
  delete process.env.VISUAL_SKIP_BUILD;
  await withParitySession(async (browser, url) => {
    const dist = join(root, 'apps/textscene-web/dist');
    const fixture = readFileSync(join(dist, 'fixtures', options.fixture));
    const sceneText = options.sceneCamera ? fixture.toString() : undefined;
    const resolvedPath = options.sceneCamera ? sceneCameraPath(sceneText, options.sceneCamera) : null;
    const inputs = evidenceSettings(argv, options, resolvedPath, sceneText);
    if (options.camera) options.lookAt = inputs.camera.lookAt;
    const fixtureSha256 = sha256(fixture);
    const bytes = await captureOursIn(browser, url, options);
    const manifest = {
      revision,
      buildSha256: buildHash(dist),
      fixtureSha256,
      argv,
      ...inputs,
      viewport,
      chromium: browser.version(),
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
  const { fixtureSha256, chromium, viewport, ...view } = common;
  if (!Array.isArray(argv)) throw new Error('Missing capture arguments');
  validateArgs(argv);
  const dimension = (n) => Number.isSafeInteger(n) && n > 0;
  if (
    !/^[a-f0-9]{40}$/.test(revision) ||
    ![buildSha256, fixtureSha256].every((s) => /^[a-f0-9]{64}$/.test(s)) ||
    !dimension(viewport?.width) ||
    !dimension(viewport?.height) ||
    typeof chromium !== 'string' ||
    !chromium ||
    !isDeepStrictEqual(evidenceSettings(argv, parseArgs(argv), view.camera?.sceneCamera), { ...view, state })
  ) {
    throw new Error(`Invalid capture metadata in ${dir}`);
  }
  if (!isDeepStrictEqual(image, imageInfo(bytes))) throw new Error(`Image mismatch in ${dir}`);
  return { revision, buildSha256, common, state, bytes };
}

export function compareCaptures(kind, left, right) {
  if (!['states', 'revisions'].includes(kind)) throw new Error('Choose states or revisions');
  const a = readCapture(left);
  const b = readCapture(right);
  if (!isDeepStrictEqual(a.common, b.common)) throw new Error('Fixture, camera, viewport or browser differs');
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

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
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
