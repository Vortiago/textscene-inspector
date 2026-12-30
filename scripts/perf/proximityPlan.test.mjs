import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { TscnParser } from '../../packages/textscene-core/src/parser/TscnParser.ts';
import { unquoteString } from '../../packages/textscene-core/src/parser/utils.ts';
import { parsedShader } from '../../packages/textscene-core/src/shaders/language/parseShader.ts';
import { builtInsNamed, variablesRead } from '../../packages/textscene-core/src/shaders/language/treeWalk.ts';
import { withEditPlan } from './editPlan.mjs';
import { writeProximityPlan } from './proximityPlan.mjs';

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'proximity-plan-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function replay(check) {
  const plan = writeProximityPlan(join(root, 'input'));
  return withEditPlan(plan, join(root, 'output'), check);
}

it('stages seven different saves and restores the original MSAA scene', () =>
  replay(({ scene, changes, workspace }) => {
    const original = readFileSync(scene);
    const project = readFileSync(join(workspace, 'project.godot'), 'utf8');
    expect(project).toContain('anti_aliasing/quality/msaa_3d=2');
    expect(project).toContain('res://perf-proximity-depth.tscn');
    expect(changes.map(({ label }) => label)).toEqual([
      'move',
      'remote',
      'offset',
      'local',
      'scale',
      'plain',
      'restore',
    ]);
    expect(changes.every(({ file }) => file === scene)).toBe(true);
    expect(changes.at(-1).contents.equals(original)).toBe(true);
    expect(new Set(changes.map(({ contents }) => contents.toString())).size).toBe(changes.length);
  }));

it('moves the fade and switches between local, remote and absent depth reads', () =>
  replay(({ changes }) => {
    const parser = new TscnParser();
    const parsed = new Map(changes.map(({ label, contents }) => [label, parser.parse(contents.toString())]));
    const node = (label, name) =>
      parsed.get(label).nodes[0].children.find((child) => child.name === name).properties;
    expect(node('move', 'Flat').transform.origin.z).toBeGreaterThan(0);
    expect(node('remote', 'Remote').visible).toBe(true);
    expect(node('offset', 'Remote').visible).toBe(true);
    for (const label of ['move', 'local', 'scale', 'plain', 'restore']) {
      expect(node(label, 'Remote').visible, label).toBe(false);
    }
    const resource = (label, id) => parsed.get(label).internalResources.find((item) => item.id === id).data;
    for (const label of ['remote', 'offset']) {
      const { tree } = parsedShader(unquoteString(resource(label, 'Offset').code));
      const depth = tree.uniforms.find(({ hint }) => hint === 'hint_depth_texture');
      expect(variablesRead(tree, (variable) => variable.isUniform)).toContain(depth?.name);
      expect(builtInsNamed(tree).has('SCREEN_UV')).toBe(label === 'offset');
    }
    expect(resource('scale', 'Scaled').billboard_keep_scale).toBe('false');
    for (const id of ['Fade', 'Face', 'Scaled']) {
      expect(resource('plain', id).proximity_fade_enabled).toBe('false');
      expect(resource('restore', id).proximity_fade_enabled).toBe('true');
    }
  }));

it('refuses to overwrite a directory', () => {
  const input = join(root, 'input');
  mkdirSync(input);
  expect(() => writeProximityPlan(input)).toThrow(/EEXIST/);
});
