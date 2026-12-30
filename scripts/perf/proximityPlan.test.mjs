import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { TscnParser } from '../../packages/textscene-core/src/parser/TscnParser.ts';
import { unquoteString } from '../../packages/textscene-core/src/parser/utils.ts';
import { resolveSubResourceRef } from '../../packages/textscene-core/src/resources/SubResourceResolver.ts';
import { parsedShader } from '../../packages/textscene-core/src/shaders/language/parseShader.ts';
import {
  everyExpression,
  everyExpressionIn,
  isCall,
} from '../../packages/textscene-core/src/shaders/language/treeWalk.ts';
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

function depthCoordinates(shader) {
  const { tree } = parsedShader(unquoteString(shader.data.code));
  const depth = tree.uniforms.find(({ hint }) => hint === 'hint_depth_texture');
  expect(depth).toBeDefined();
  const calls = tree.functions.flatMap(({ body }) => [...everyExpressionIn(body)].filter(isCall));
  const samples = calls.filter(
    ({ rname, operands: [sampler] }) =>
      rname === 'textureLod' && sampler?.isUniform && sampler.name === depth.name
  );
  expect(samples).toHaveLength(1);
  return samples[0].operands[1];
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
    const node = (label, name) => parsed.get(label).nodes[0].children.find((child) => child.name === name);
    const material = (label, name) => {
      const { type, rawProperties, properties } = node(label, name);
      const { internalResources } = parsed.get(label);
      expect(type, name).toBe('MeshInstance3D');
      expect(properties.visible, name).not.toBe(false);
      expect(resolveSubResourceRef(rawProperties.mesh, internalResources)?.type, name).toBe('QuadMesh');
      return resolveSubResourceRef(rawProperties.material_override, internalResources);
    };
    expect(node('move', 'Flat').properties.transform.origin.z).toBeGreaterThan(0);
    for (const label of ['move', 'local', 'scale', 'plain', 'restore']) {
      expect(node(label, 'Remote').properties.visible, label).toBe(false);
    }
    for (const label of ['remote', 'offset']) {
      expect(node(label, 'Remote').properties.visible, label).toBe(true);
      const remote = material(label, 'Remote');
      expect(remote?.type, label).toBe('ShaderMaterial');
      const shader = resolveSubResourceRef(remote.data.shader, parsed.get(label).internalResources);
      expect(shader?.type, label).toBe('Shader');
      const uv = depthCoordinates(shader);
      const readsScreen = [...everyExpression(uv)].some((part) => part.name === 'SCREEN_UV');
      expect(readsScreen, label).toBe(label === 'offset');
      expect(uv.name, label).not.toBe('SCREEN_UV');
    }
    expect(material('scale', 'Wide').data.billboard_keep_scale).toBe('false');
    for (const name of ['Flat', 'Facing', 'Wide']) {
      expect(material('plain', name).data.proximity_fade_enabled, name).toBe('false');
      expect(material('restore', name).data.proximity_fade_enabled, name).toBe('true');
    }
  }));

it('refuses to overwrite a directory', () => {
  const input = join(root, 'input');
  mkdirSync(input);
  expect(() => writeProximityPlan(input)).toThrow(/EEXIST/);
});
