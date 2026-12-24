import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { TscnParser } from '../../packages/textscene-core/src/parser/TscnParser.ts';
import { writeCullPlan } from './cullPlan.mjs';
import { withEditPlan } from './editPlan.mjs';

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cull-plan-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('exercises culling and dependency edits before restoring all three files', async () => {
  const plan = writeCullPlan(join(root, 'input'));
  await withEditPlan(plan, join(root, 'output'), ({ scene, changes, workspace }) => {
    const mesh = join(workspace, 'Box.tres');
    const shader = join(workspace, 'weave.gdshader');
    const files = [scene, mesh, shader];
    const original = files.map((file) => readFileSync(file));
    expect(changes.map((change) => change.file)).toEqual([
      scene,
      scene,
      scene,
      scene,
      mesh,
      shader,
      scene,
      ...files,
    ]);
    const parser = new TscnParser();
    const children = new Map();
    for (const { file, label, contents } of changes) {
      expect(contents.equals(readFileSync(file)), label).toBe(false);
      writeFileSync(file, contents);
      if (file !== scene) continue;
      const parsed = parser.parse(contents.toString());
      const pivot = parsed.nodes[0].children.find((node) => node.name === 'Pivot');
      if (label === 'move-parent') expect(pivot.properties.transform.origin.x).toBeLessThan(0);
      children.set(label, pivot.children.find((node) => node.name === 'Left')?.properties);
    }
    expect(children.get('move-parent')).toBeDefined();
    expect(children.get('detach-transform')).toMatchObject({ top_level: true });
    expect(children.get('move-bounds').customAabb.position.x).toBe(100);
    expect(children.get('grow-margin')).toMatchObject({ extraCullMargin: 110 });
    expect(children.has('remove-child')).toBe(true);
    expect(children.get('remove-child')).toBeUndefined();
    expect(children.get('restore-child')).toMatchObject({ customAabb: null, extraCullMargin: 0 });
    expect(files.map((file) => readFileSync(file))).toEqual(original);
  });
});

it('refuses to overwrite a previous recording', () => {
  expect(() => writeCullPlan(root)).toThrow(/EEXIST/);
});
