import { writeFileSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import staged from '../../lint-staged.config.mjs';
import { REPO_ROOT } from '../repoRoot.mjs';
import { fixtureCheckout, stored, unstored } from '../visual/fixtureCheckout.testkit.mjs';
import { lintFixtures } from './lintFixtures.mjs';

function errors() {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  onTestFinished(() => error.mockRestore());
  return error;
}

it.each(['unit-box.TsCn', 'material.TrEs'])('stages %s for fixture lint', (name) => {
  expect(Object.entries(staged).find(([pattern]) => matchesGlob(name, pattern))?.[1][0]).toBe(
    'node scripts/lintFixtures.mjs'
  );
});

it('checks the golden headers once for a staged fixture, after its lint', () => {
  const [, goldenHeaders] = Object.entries(staged).find(([pattern]) => matchesGlob('a.tscn', pattern))[1];
  expect(goldenHeaders(['/repo/scenes/fixtures/unit-a.tscn', '/repo/scenes/fixtures/unit-b.tscn'])).toBe(
    'node scripts/visual/goldenHeaders.mjs'
  );
});

it('skips the golden headers for a staged scene outside the fixtures', () => {
  const [, goldenHeaders] = Object.entries(staged).find(([pattern]) => matchesGlob('a.tscn', pattern))[1];
  expect(goldenHeaders(['/repo/vendor/demo/main.tscn'])).toEqual([]);
});

it('reports the missing input paths', async () => {
  const error = errors();
  expect(await lintFixtures([])).toBe(1);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('received none'));
});

it.each(['unit-box-mesh.tscn', 'unit-box.TSCN'])(
  'accepts stored poses in %s without a manifest',
  async (name) => {
    const { root, file } = fixtureCheckout(stored, name);
    expect(await lintFixtures([file], root, vi.fn())).toBe(0);
  }
);

it.each(['unit-box-mesh.tscn', 'unit-box.TSCN'])('rejects nonstored poses in %s', async (name) => {
  const { root, file } = fixtureCheckout(unstored, name);
  const error = errors();
  expect(await lintFixtures([file], root, vi.fn())).toBe(1);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('Root (Node3D) uses nonstored position'));
});

it('rejects malformed stored transforms', async () => {
  const { root, file } = fixtureCheckout('transform = Transform3D(invalid, values, here)');
  const report = vi.fn();
  expect(await lintFixtures([file], root, report)).toBe(1);
  expect(report).toHaveBeenCalledWith(expect.objectContaining({ filePath: file, hasErrors: true }));
});

it('reports both pose errors and resource lint errors in one batch', async () => {
  const { root, file, dir } = fixtureCheckout(unstored);
  const resource = join(dir, 'box.tres');
  writeFileSync(resource, '[gd_resource type="BoxMesh" format=3]\n[resource]\nsize = "invalid"');
  const report = vi.fn();
  const error = errors();
  expect(await lintFixtures([file, resource], root, report)).toBe(1);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('nonstored position'));
  expect(report).toHaveBeenCalledWith(expect.objectContaining({ filePath: resource, hasErrors: true }));
});

it('skips intentional negative fixtures', async () => {
  const report = vi.fn();
  const file = join(REPO_ROOT, 'scenes/fixtures/edge-invalid-transform.tscn');
  expect(await lintFixtures([file], REPO_ROOT, report)).toBe(0);
  expect(report).not.toHaveBeenCalled();
});

it.each(['unit-sprite2d-untextured.tscn', 'test-missing-external-scene.tscn'])(
  'accepts intentional warnings in %s',
  async (name) => {
    const file = join(REPO_ROOT, 'scenes/fixtures', name);
    const report = vi.fn();
    expect(await lintFixtures([file], REPO_ROOT, report)).toBe(0);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ filePath: file, hasErrors: false }));
  }
);
