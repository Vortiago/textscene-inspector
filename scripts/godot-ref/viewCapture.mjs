import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { PNG } from 'pngjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { resolveProjectRoot } from './projectRoot.mjs';
import { CONVENTION, validateManifest, validateNodePaths } from './viewManifest.mjs';

const IMAGE = 'reference.png';
const MANIFEST = 'manifest.json';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const portable = (root, path) => relative(root, path).split(sep).join('/');
const outside = (path) => path === '..' || path.startsWith('../') || isAbsolute(path);

export function validateCaptureOptions(options) {
  const { captureDir, captureNodes, mode, previews, gpuTimeFrames, priorSizes, renderingDriver } = options;
  if (!captureDir) {
    if (captureNodes?.length) throw new Error('--capture-node needs --capture-dir');
    return;
  }
  validateNodePaths(captureNodes ?? []);
  if (gpuTimeFrames) throw new Error('Run --capture-dir separately from --gpu-time');
  if (!previews || !['auto', '3d'].includes(mode) || priorSizes?.length)
    throw new Error('--capture-dir needs a static 3D preview');
  if (renderingDriver && renderingDriver !== 'vulkan')
    throw new Error('--capture-dir requires Forward+ on Vulkan');
  if (
    options.scene &&
    options.report &&
    !outside(portable(resolveProjectRoot(options.scene), options.report))
  )
    throw new Error('--capture-dir needs --report outside the source project');
  for (const path of [options.report, options.out]) {
    if (path && [IMAGE, MANIFEST].some((file) => resolve(path) === resolve(captureDir, file)))
      throw new Error('--capture-dir must keep its own image and manifest separate from --out and --report');
  }
}

/** Hash the staged project before import, including binary resources, shader includes and import settings. */
async function projectInputs(root) {
  const paths = [];
  async function collect(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (dir === root && entry.name === '.godot') continue;
      const file = join(dir, entry.name);
      // Staging dereferences links. Keep the same res:// names when reading the original project.
      const kind = entry.isSymbolicLink() ? await stat(file) : entry;
      if (kind.isDirectory()) await collect(file);
      else if (kind.isFile()) paths.push(portable(root, file));
    }
  }
  await collect(root);
  const inputs = [];
  for (const path of paths.sort()) inputs.push({ path, sha256: hash(await readFile(join(root, path))) });
  return inputs;
}

function checkInputs(expected, actual) {
  if (isDeepStrictEqual(expected, actual)) return;
  const held = new Map(expected.map((input) => [input.path, input.sha256]));
  const changed = actual.find((input) => held.get(input.path) !== input.sha256);
  const seen = new Set(actual.map((input) => input.path));
  const path = changed?.path ?? expected.find((input) => !seen.has(input.path))?.path;
  throw new Error(`Capture input changed at ${path}, recapture the view`);
}

function checkImage(png, manifest) {
  if (hash(png) !== manifest.image.sha256) throw new Error('reference.png checksum differs from manifest');
  const { width, height } = PNG.sync.read(png);
  if (!isDeepStrictEqual([width, height], manifest.draw.targetSize))
    throw new Error('reference.png dimensions differ from the selected draw');
}

async function measure(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (cause) {
    throw new Error('No complete Forward+ draw from the capture callback', { cause });
  }
}

/** The files emitted by one invocation. Only the manifest commits the completed capture. */
export async function prepareCapture({
  work,
  root,
  scenePath,
  out,
  captureDir,
  captureNodes,
  settings,
  restore,
}) {
  const dir = resolve(captureDir);
  if (!outside(portable(root, dir)) || !outside(portable(root, out)))
    throw new Error('Keep --capture-dir and --out outside the source project to preserve the inputs');
  await mkdir(dir, { recursive: true });
  if ((await readdir(dir)).length) throw new Error('Choose an empty --capture-dir for each capture');
  const file = join(work, '__ref_view_' + randomUUID() + '.json');
  const source = portable(REPO_ROOT, root);
  const fixture = { root: !source || outside(source) ? null : source, scene: portable(root, scenePath) };
  let inputs;
  return {
    out: file,
    nodes: captureNodes,
    restore,
    async recordInputs(staged) {
      inputs = await projectInputs(staged);
      // An edit can land between reading the capture and copying the project.
      if (restore) checkInputs(restore.inputs, inputs);
    },
    async save(renderer, mode) {
      if (mode !== '3d' || !renderer?.viewport) throw new Error('Expected a rendered 3D root viewport');
      const { revision, camera, nodes, viewport, draw } = await measure(file);
      const { version, method, driver, adapter } = renderer;
      const png = await readFile(out);
      const manifest = {
        version: 1,
        convention: CONVENTION,
        fixture,
        inputs,
        engine: { version, revision, method, driver, adapter },
        settings: { ...settings, captureNodes },
        camera,
        nodes,
        viewport,
        draw,
        image: { file: IMAGE, sha256: hash(png) },
      };
      validateManifest(manifest);
      if (!isDeepStrictEqual(renderer.viewport.size, draw.targetSize))
        throw new Error('Viewport and capture callback target sizes differ');
      checkImage(png, manifest);
      await writeFile(join(dir, IMAGE), png, { flag: 'wx' });
      await writeFile(join(dir, MANIFEST), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
    },
  };
}

/** Reads a capture. Supply the original scene path for a project outside the checkout. */
export async function readCapture(dir, { repoRoot = REPO_ROOT, scene } = {}) {
  const manifest = JSON.parse(await readFile(join(dir, MANIFEST), 'utf8'));
  validateManifest(manifest);
  const png = await readFile(join(dir, IMAGE));
  checkImage(png, manifest);
  const fixture = manifest.fixture;
  if (fixture.root === null && !scene) throw new Error('An external capture needs the original scene path');
  const scenePath = scene ? resolve(scene) : resolve(repoRoot, fixture.root, fixture.scene);
  const root = resolveProjectRoot(scenePath, repoRoot);
  if (
    portable(root, scenePath) !== fixture.scene ||
    (fixture.root !== null && portable(repoRoot, root) !== fixture.root)
  )
    throw new Error('Capture fixture path changed, recapture the view');
  checkInputs(manifest.inputs, await projectInputs(root));
  return { manifest, png, scenePath };
}
