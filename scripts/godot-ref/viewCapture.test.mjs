import { describe, expect, it } from 'vitest';
import { cp, mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { bootstrapScript, parseArgs } from './run.mjs';
import { prepareCapture, readCapture } from './viewCapture.mjs';
import { floatLanes, validateManifest } from './viewManifest.mjs';

const fixture = 'world.tscn';
const call = ['--capture-dir', 'measured', '--capture-node', 'Arm/Hand'];

describe('ref:godot --capture-dir', () => {
  it('keeps selected paths and ordered overrides without adding defaults to a plain render', () => {
    const args = parseArgs([
      fixture,
      ...call,
      '--set',
      'Arm:visible=true',
      '--settle',
      '--capture-node',
      'Arm',
      '--call',
      'Arm:show',
    ]);
    expect(args.captureNodes).toEqual(['Arm/Hand', 'Arm']);
    expect(args.hostCalls).toEqual([
      { path: 'Arm', property: 'visible', text: 'true' },
      { settle: true },
      { path: 'Arm', method: 'show', args: [] },
    ]);
    expect(parseArgs([fixture])).not.toHaveProperty('captureDir');
    const script = bootstrapScript({
      scenePath: 'res://world.tscn',
      canvas2DSize: { width: 320, height: 240 },
    });
    expect(script).not.toContain('ViewProbe');
    expect(script).not.toContain('CompositorEffect');
  });

  it.each([
    ['--capture-node', 'Arm'],
    ['--capture-dir'],
    ['--capture-dir', '--capture-node', 'Arm'],
    [...call, '--capture-dir', 'other'],
    [...call, '--capture-node'],
    [...call, '--capture-node', 'Arm/Hand'],
    [...call, '--capture-node', '../root'],
    [...call, '--capture-node', '/root/Camera'],
    [...call, '--capture-node', 'Arm:position'],
    [...call, '--gpu-time'],
    [...call, '--no-previews'],
    [...call, '--mode', '2d'],
    [...call, '--rendering-driver', 'opengl3'],
    [...call, '--report', 'measured/manifest.json'],
    [...call, '--out', 'measured/reference.png'],
  ])('rejects incompatible or incomplete capture options %s', (...flags) => {
    expect(() => parseArgs([fixture, ...flags])).toThrow(/capture/);
  });
});

const pose =
  '0000803f' + '00000000'.repeat(3) + '0000803f' + '00000000'.repeat(3) + '0000803f' + '00000000'.repeat(3);
const projection = pose + '0000803f'.repeat(4);

async function example(onTestFinished) {
  const repoRoot = await mkdtemp(join(tmpdir(), 'capture-test-'));
  onTestFinished(() => rm(repoRoot, { recursive: true, force: true }));
  const root = join(repoRoot, 'project');
  const work = join(repoRoot, 'work');
  const captureDir = join(repoRoot, 'view');
  await mkdir(root);
  await mkdir(work);
  const scenePath = join(root, fixture);
  const out = join(work, 'render.png');
  await writeFile(scenePath, '[gd_scene format=3]');
  await writeFile(join(root, 'project.godot'), 'config_version=5');
  await writeFile(join(root, 'lighting.gdshaderinc'), 'const float x = 0.1;');
  await writeFile(join(root, 'sprite.png.import'), '[remap]');
  const options = {
    work,
    root,
    scenePath,
    captureDir,
    out,
    captureNodes: ['Arm'],
    settings: {
      width: 4,
      height: 3,
      renderingDriver: null,
      particles: 0,
      hostCalls: [],
      debugCollisions: false,
      view: {
        camera: null,
        lookAt: null,
        sceneCamera: false,
        sceneCameraPath: null,
        frame: false,
        fov: 70,
        fovExplicit: false,
      },
    },
  };
  const capture = await prepareCapture(options);
  await capture.recordInputs(root);
  const png = PNG.sync.write(new PNG({ width: 4, height: 3 }));
  await writeFile(out, png);
  const report = {
    revision: 'a'.repeat(40),
    camera: {
      local: pose,
      global: pose,
      path: null,
      adjusted: pose,
      projection: 0,
      keepAspect: 1,
      rawProjection: projection,
      lens: '0000803f'.repeat(8),
    },
    nodes: [{ path: 'Arm', local: pose, global: pose }],
    viewport: { size: [4, 3], msaa: 0, screenSpaceAA: 0, taa: false, scaling: 0, scale: '0000803f' },
    draw: {
      ordinal: 8,
      completed: 8,
      callbacks: 1,
      target: '123',
      rootTarget: '123',
      views: 1,
      targetSize: [4, 3],
      internalSize: [4, 3],
      camera: pose,
      correctedProjection: projection,
    },
  };
  const renderer = {
    method: 'forward_plus',
    driver: 'vulkan',
    adapter: 'test',
    version: '4.6.3-stable',
    viewport: { size: [4, 3] },
  };
  const read = () => readCapture(captureDir, { repoRoot, scene: scenePath });
  return { capture, options, report, renderer, read };
}

async function saved(onTestFinished) {
  const sample = await example(onTestFinished);
  const { capture, report, renderer } = sample;
  await writeFile(capture.out, JSON.stringify(report));
  await capture.save(renderer, '3d');
  return sample;
}

describe('a saved Forward+ view', () => {
  it('recovers float32 lanes from bytes and rejects a truncated or non-finite value', () => {
    expect(floatLanes('00000080010000000000a03f', 3, 'x')).toEqual([-0, 2 ** -149, 1.25]);
    for (const bits of ['00', '0000807f', '0000c07f', '0000AA88'])
      expect(() => floatLanes(bits, 1, 'lane')).toThrow('lane');
  });

  it('rejects a missing callback and never publishes an incomplete capture', async ({ onTestFinished }) => {
    const { capture, options, renderer } = await example(onTestFinished);
    await expect(capture.save(renderer, '3d')).rejects.toThrow('callback');
    await expect(readFile(join(options.captureDir, 'manifest.json'))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('reports the changed input and guards the stored image and directory', async ({ onTestFinished }) => {
    const { options, read } = await saved(onTestFinished);
    const { manifest } = await read();
    expect(manifest.inputs.map((f) => f.path)).toEqual([
      'lighting.gdshaderinc',
      'project.godot',
      'sprite.png.import',
      fixture,
    ]);
    await expect(prepareCapture(options)).rejects.toThrow('empty');
    const include = join(options.root, 'lighting.gdshaderinc');
    const restore = await prepareCapture({
      ...options,
      captureDir: join(options.work, 'fresh'),
      restore: manifest,
    });
    await writeFile(include, 'const float x = 0.2;');
    await expect(read()).rejects.toThrow('lighting.gdshaderinc');
    await expect(restore.recordInputs(options.root)).rejects.toThrow('lighting.gdshaderinc');
    await writeFile(include, 'const float x = 0.1;');
    await writeFile(join(options.captureDir, 'reference.png'), 'not a PNG');
    await expect(read()).rejects.toThrow('checksum');
  });

  it('checks linked resources by their staged paths without hashing import caches', async ({
    onTestFinished,
  }) => {
    const { capture, options, renderer, report, read } = await example(onTestFinished);
    const { root, work } = options;
    const shared = join(work, 'shared');
    await mkdir(shared);
    await writeFile(join(shared, 'light.gdshader'), 'shader_type spatial;');
    await symlink(shared, join(root, 'art'), 'junction');
    const staged = join(work, 'staged');
    await cp(root, staged, { recursive: true, dereference: true });
    await capture.recordInputs(staged);
    await writeFile(capture.out, JSON.stringify(report));
    await capture.save(renderer, '3d');
    await mkdir(join(root, '.godot'));
    await writeFile(join(root, '.godot', 'cache'), 'changed');
    expect((await read()).manifest.inputs[0].path).toBe('art/light.gdshader');
    await writeFile(join(shared, 'light.gdshader'), 'shader_type canvas_item;');
    await expect(read()).rejects.toThrow('art/light.gdshader');
    await expect(prepareCapture({ ...options, out: join(root, 'image.png') })).rejects.toThrow('--out');
  });

  it('refuses stale, ambiguous or malformed data by field', async ({ onTestFinished }) => {
    const { read } = await saved(onTestFinished);
    const { manifest } = await read();
    for (const [field, value] of [
      ['version', 2],
      ['engine.version', '4.5.3-stable (official)'],
      ['engine.driver', 'opengl3'],
      ['engine.revision', 'unknown'],
      ['fixture.scene', '../scene.tscn'],
      ['convention.corrected', 'raw'],
      ['convention.projection', 'Godot rows X,Y,Z,W'],
      ['nodes.0.local', '00'],
      ['nodes.0.path', 'Wrong'],
      ['camera.rawProjection', null],
      ['draw.correctedProjection', 'xyz'],
      ['draw.camera', null],
      ['draw.camera', '00000000'.repeat(12)],
      ['draw.ordinal', 7],
      ['draw.error', 'overlapping capture draws'],
      ['draw.callbacks', 0],
      ['draw.callbacks', 2],
      ['draw.target', '456'],
      ['draw.views', 2],
      ['draw.targetSize', [3, 4]],
      ['draw.internalSize', null],
      ['settings.hostCalls', [{}]],
      ['settings.shaderTime', -1],
      ['settings.shaderTime', 1e308],
      ['settings.shaderTime', '2'],
      ['settings.view', null],
      ['image.file', '../../reference.png'],
    ]) {
      const bad = structuredClone(manifest);
      const keys = field.split('.');
      const key = keys.pop();
      keys.reduce((obj, name) => obj[name], bad)[key] = value;
      expect(() => validateManifest(bad), field).toThrow(/Invalid Forward\+ capture/);
    }
  });

  it.for([1, 'settle'])(
    'refuses a pinned shader time beside particles at %s',
    async (particles, { onTestFinished }) => {
      const { read } = await saved(onTestFinished);
      const { manifest } = await read();
      Object.assign(manifest.settings, { shaderTime: 2, particles: 0 });
      expect(() => validateManifest(manifest)).not.toThrow();
      manifest.settings.particles = particles;
      expect(() => validateManifest(manifest)).toThrow('settings.shaderTime');
    }
  );
});
