import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import staged from '../../lint-staged.config.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { checkCaptureFixtures } from '../visual/checkCaptureFixtures.mjs';
import { lintFixtures } from './lintFixtures.mjs';

function checkout(name = 'unit-box-mesh.tscn') {
  const root = mkdtempSync(join(tmpdir(), 'lint-fixtures-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'scenes', 'fixtures');
  mkdirSync(dir, { recursive: true });
  return { root, file: join(dir, name) };
}

const heading = '[gd_scene format=3]\n[node name="Root" type="Node3D"]\n';
const stored = 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)';

it.each(['unit-box.TsCn', 'material.TrEs'])('stages %s for fixture lint', (name) => {
  expect(Object.entries(staged).find(([pattern]) => matchesGlob(name, pattern))?.[1]).toBe(
    'node scripts/lintFixtures.mjs'
  );
});

it.each(['unit-box-mesh.tscn', 'unit-box.TSCN'])(
  'checks %s without a manifest, then checks both kinds of bad edit',
  async (name) => {
    const { root, file } = checkout(name);
    const report = vi.fn();
    const lint = () => lintFixtures([file], root, report);
    writeFileSync(file, heading + stored);
    expect(await lint()).toBe(0);
    writeFileSync(file, heading + 'position = Vector3(1, 2, 3)');
    await expect(lint()).rejects.toThrow('Root (Node3D) uses nonstored position');
    writeFileSync(file, heading + 'transform = Transform3D(invalid, values, here)');
    expect(await lint()).toBe(1);
    expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ filePath: file, hasErrors: true }));
  }
);

it('skips negatives and accepts intentional advisories and missing references', async () => {
  const files = [
    'edge-invalid-transform.tscn',
    'unit-sprite2d-untextured.tscn',
    'test-missing-external-scene.tscn',
  ].map((file) => join(REPO_ROOT, 'scenes/fixtures', file));
  const report = vi.fn();
  expect(await lintFixtures(files, REPO_ROOT, report)).toBe(0);
  expect(report.mock.calls.map(([result]) => result.filePath)).toEqual(files.slice(1));
});

it('checks evidence in a checkout without the guard, even when the tool has a valid fixture of the same name', async () => {
  const { root, file } = checkout();
  const scenes = [{ file: 'unit-box-mesh.tscn' }];
  writeFileSync(file, heading + 'position = Vector3(1, 2, 3)');
  await expect(checkCaptureFixtures(scenes, root)).rejects.toThrow('nonstored position');
  writeFileSync(file, heading + stored);
  await checkCaptureFixtures(scenes, root);
}, 30000);
