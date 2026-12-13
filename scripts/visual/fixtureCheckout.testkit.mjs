import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

export const stored = 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)';
export const unstored = 'position = Vector3(1, 2, 3)';

export function fixtureCheckout(pose, name = 'unit-box-mesh.tscn') {
  const root = mkdtempSync(join(tmpdir(), 'lint-fixtures-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'scenes', 'fixtures');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, '[gd_scene format=3]\n[node name="Root" type="Node3D"]\n' + pose);
  return { root, file, dir };
}
