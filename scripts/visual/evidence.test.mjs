import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { expect, it, onTestFinished } from 'vitest';
import { parseArgs } from '../godot-ref/capture-ours.mjs';
import { sceneCameraPath } from '../godot-ref/ourCamera.mjs';
import { compareCaptures, evidenceSettings, targetOptions } from './evidence.mjs';

const changedBuild = { revision: 'a'.repeat(40), buildSha256: 'b'.repeat(64) };
const collisions = {
  argv: ['scene.tscn', '--2d', '--collisions'],
  state: { showCollisions: true, hostCalls: [] },
};

function record(overrides = {}, color = 0, width = 1) {
  const dir = mkdtempSync(join(tmpdir(), 'capture-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const bytes = PNG.sync.write({ width, height: 1, data: Buffer.alloc(width * 4, color) });
  const manifest = {
    revision: 'c'.repeat(40),
    buildSha256: 'd'.repeat(64),
    fixture: 'scene.tscn',
    fixtureSha256: 'e'.repeat(64),
    argv: ['scene.tscn', '--2d'],
    camera: '2d',
    state: { showCollisions: false, hostCalls: [] },
    chromium: '123.0',
    renderer: 'ANGLE (Mesa, Vulkan llvmpipe)',
    glRenderer: 'ANGLE (Mesa, Vulkan llvmpipe-26.2.8)',
    driverVersion: '26.2.8',
    viewport: { width: 1600, height: 900 },
    image: { width, height: 1, sha256: createHash('sha256').update(bytes).digest('hex') },
    ...overrides,
  };
  writeFileSync(join(dir, 'capture.json'), JSON.stringify(manifest));
  writeFileSync(join(dir, 'capture.png'), bytes);
  return dir;
}

it('measures even one step of pixel change and accepts identical output across builds', () => {
  const base = record();
  for (const color of [0, 1]) {
    expect(compareCaptures('revisions', base, record(changedBuild, color))).toMatchObject({
      kind: 'revisions',
      changedPixels: color,
    });
  }
});

it('labels settings on one build as states only', () => {
  const base = record();
  const overlay = record(collisions, 1);
  expect(compareCaptures('states', base, overlay)).toMatchObject({ kind: 'states', changedPixels: 1 });
  expect(() => compareCaptures('revisions', base, overlay)).toThrow(/Before/);
  expect(() => compareCaptures('states', base, base)).toThrow(/States/);
  expect(() => compareCaptures('states', base, record({ ...changedBuild, ...collisions }))).toThrow(/States/);
});

it.each([
  { revision: changedBuild.revision },
  { buildSha256: changedBuild.buildSha256 },
  { ...changedBuild, ...collisions },
  { ...changedBuild, fixtureSha256: 'f'.repeat(64) },
  { ...changedBuild, argv: ['other.tscn', '--2d'], fixture: 'other.tscn' },
  { ...changedBuild, argv: ['scene.tscn', '--frame'], camera: 'frame' },
  { ...changedBuild, viewport: { width: 1200, height: 900 } },
  { ...changedBuild, chromium: '124.0' },
  { ...changedBuild, camera: 'editor' },
  { ...changedBuild, fixtureSha256: undefined },
  { ...changedBuild, argv: ['scene.tscn', '--2d', '--out', 'bad.png'] },
])('refuses an invalid before/after pair %j', (override) => {
  const a = record();
  const b = record(override);
  expect(() => compareCaptures('revisions', a, b)).toThrow();
});

it('rejects a replaced image and a resized canvas', () => {
  const a = record();
  const b = record(changedBuild, 0, 2);
  expect(() => compareCaptures('revisions', a, b)).toThrow(/Canvas sizes/);
  writeFileSync(join(b, 'capture.png'), PNG.sync.write({ width: 2, height: 1, data: Buffer.alloc(8, 1) }));
  expect(() => compareCaptures('revisions', a, b)).toThrow(/Image mismatch/);
});

const root = '[node name="World" type="Node3D"]\n';
const scene = root + '[node name="Eye" type="Camera3D" parent="."]\n';

function cameraFor(text, ...path) {
  const argv = ['scene.tscn', '--scene-camera', ...path];
  const options = parseArgs(argv);
  return evidenceSettings(argv, options, sceneCameraPath(text, options.sceneCamera), text).camera;
}

it('records the resolved camera for default, relative and rooted requests', () => {
  for (const path of [[], ['Eye'], ['World/Eye'], ['Alias/Eye']]) {
    expect(cameraFor(scene, ...path)).toEqual({ sceneCamera: 'World/Eye' });
  }
});

it('rejects both the first-camera fallback and the editor fallback', () => {
  expect(() => cameraFor(scene, 'Alias/Missing')).toThrow(/Scene camera/);
  expect(() => cameraFor(scene, 'Missing')).toThrow(/Scene camera/);
  expect(() => cameraFor(root, 'Missing')).toThrow(/Scene camera/);
  expect(() => cameraFor(root)).toThrow(/Scene camera/);
});

it('checks the actual default scene camera path across revisions', () => {
  const argv = ['scene.tscn', '--scene-camera'];
  const a = record({ argv, camera: cameraFor(scene) });
  const b = record({ ...changedBuild, argv, camera: { sceneCamera: 'World/Other' } });
  expect(() => compareCaptures('revisions', a, b)).toThrow(/camera/);
});

it('round trips signed zeros and the default look-at through JSON', () => {
  const argv = ['scene.tscn', '--camera', '-0,2,5'];
  const inputs = evidenceSettings(argv, parseArgs(argv));
  expect(inputs.camera).toEqual({ position: [0, 2, 5], lookAt: [0, 0, 0] });
  const a = record({ argv, ...inputs });
  const b = record({
    ...changedBuild,
    ...inputs,
    argv: ['scene.tscn', '--camera', '0,2,5', '--look-at', '0,-0,0'],
  });
  expect(compareCaptures('revisions', a, b).changedPixels).toBe(0);
});

it('checks ordered host operations and refuses unsupported target settings', () => {
  const argv = [
    'scene.tscn',
    '--camera',
    '2,3,4',
    '--set',
    'Eye:visible=true',
    '--call',
    'Eye:show',
    '--collisions',
  ];
  const parsed = parseArgs(argv);
  expect(evidenceSettings(argv, parsed).state.hostCalls).toEqual([
    { path: 'Eye', property: 'visible', text: 'true' },
    { path: 'Eye', method: 'show', args: [] },
  ]);
  for (const changed of [{ camera: null }, { hostCalls: [] }, { showCollisions: false }]) {
    expect(() => evidenceSettings(argv, { ...parsed, ...changed })).toThrow(/Target harness/);
  }
});

it('rejects conflicting modes and unsupported states', () => {
  const argv = ['scene.tscn', '--camera', '1,2,3', '--2d'];
  expect(() => evidenceSettings(argv, parseArgs(argv))).toThrow(/one camera/);
  for (const flag of ['--gpu-time', '--probe', '--effect-stages', '--collisions']) {
    const a = record();
    const b = record({ ...changedBuild, argv: [...collisions.argv, flag] });
    expect(() => compareCaptures('revisions', a, b)).toThrow(/capture option/);
  }
});

it('rejects an unverified camera path inside an instanced scene', () => {
  const text = readFileSync(
    new URL('../../scenes/fixtures/unit-world-environment-tree-order.tscn', import.meta.url),
    'utf8'
  );
  expect(sceneCameraPath(text, 'RedInstance/Missing')).toBe('Root/RedInstance/Missing');
  expect(() => cameraFor(text, 'RedInstance/Missing')).toThrow(/Scene camera/);
});

it('rejects a free camera at its default or explicit target', () => {
  for (const flags of [['-0,0,0'], ['1,2,3', '--look-at', '1,2,3']]) {
    const argv = ['scene.tscn', '--camera', ...flags];
    expect(() => evidenceSettings(argv, parseArgs(argv))).toThrow(/Camera position equals its target/);
  }
});

it.each([
  ['renderer', 'ANGLE (SwiftShader)'],
  ['glRenderer', 'ANGLE (Mesa, Vulkan llvmpipe-26.2.9)'],
  ['driverVersion', '26.2.9'],
  ['driverVersion', null],
  ['renderer', undefined],
  ['glRenderer', ''],
  ['fixtureSha256', 'invalid'],
])('names a missing or differing %s', (field, value) => {
  const a = record();
  const b = record({ ...changedBuild, [field]: value });
  expect(() => compareCaptures('revisions', a, b)).toThrow(field);
});

it('accepts matching renderer strings when Chromium lacks a separate driver version', () => {
  const a = record({ driverVersion: null });
  const b = record({ ...changedBuild, driverVersion: null });
  expect(compareCaptures('revisions', a, b).changedPixels).toBe(0);
});

it('names invalid comparison kinds and fixture IDs', () => {
  expect(() => compareCaptures('unknown')).toThrow(/states or revisions.*unknown/);
  const a = record({ argv: ['invalid.png'] });
  expect(() => compareCaptures('states', a, a)).toThrow(/fixture ID.*invalid.png/);
});

it('uses the target parser when the required parity functions exist', async () => {
  const harness = await import('../godot-ref/capture-ours.mjs');
  const argv = ['scene.tscn', '--2d'];
  expect(targetOptions(harness, argv)).toEqual(parseArgs(argv));
});

it('reports the oldest supported revision and missing parity functions', () => {
  expect(() => targetOptions({ parseArgs }, ['scene.tscn'])).toThrow(
    /bd8f735bd.*withParitySession.*captureOursIn/
  );
});

it('rejects a target that lacks the host call list', async () => {
  const harness = await import('../godot-ref/capture-ours.mjs');
  expect(() => targetOptions({ ...harness, parseArgs: () => ({}) }, ['scene.tscn'])).toThrow(
    /bd8f735bd.*hostCalls/
  );
});
