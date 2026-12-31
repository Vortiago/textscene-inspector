import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TscnParser } from '../../packages/textscene-core/src/parser/TscnParser.ts';
import { unquoteString } from '../../packages/textscene-core/src/parser/utils.ts';
import { resolveSubResourceRef } from '../../packages/textscene-core/src/resources/SubResourceResolver.ts';
import { GlslangFolding } from '../../packages/textscene-core/src/shaders/language/glslangFolding.ts';
import { godotConstantDouble } from '../../packages/textscene-core/src/shaders/language/godotNumber.ts';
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

function sampleAt(uv, position) {
  const folding = new GlslangFolding(godotConstantDouble);
  for (const part of everyExpression(uv)) {
    if (part.kind === 'variable' && part.name === 'SCREEN_UV') folding.bindConstant(part, position);
  }
  return folding.lanesOf(uv);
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

describe('depth readers after a save', () => {
  let scenes;
  beforeEach(async () => {
    const parser = new TscnParser();
    scenes = await replay(
      ({ changes }) =>
        new Map(changes.map(({ label, contents }) => [label, parser.parse(contents.toString())]))
    );
  });

  function node(label, name) {
    return scenes.get(label).nodes[0].children.find((child) => child.name === name);
  }

  function material(label, name) {
    const ref = node(label, name).rawProperties.material_override;
    return resolveSubResourceRef(ref, scenes.get(label).internalResources);
  }

  it('keeps a visible quad on each mesh that samples depth', () => {
    for (const [label, scene] of scenes) {
      const names = ['Flat', 'Facing', 'Wide'];
      if (label === 'remote' || label === 'offset') names.push('Remote');
      for (const name of names) {
        const { type, rawProperties, properties } = node(label, name);
        const mesh = resolveSubResourceRef(rawProperties.mesh, scene.internalResources);
        expect(type, name).toBe('MeshInstance3D');
        expect(properties.visible, name).not.toBe(false);
        expect(mesh?.type, name).toBe('QuadMesh');
      }
    }
  });

  it('hides the remote reader for local fades and when no depth reader remains', () => {
    for (const label of ['move', 'local', 'scale', 'plain', 'restore']) {
      expect(node(label, 'Remote').properties.visible, label).toBe(false);
    }
  });

  it('connects the centre and offset samples to the material on the remote mesh', () => {
    for (const label of ['remote', 'offset']) {
      expect(node(label, 'Remote').properties.visible, label).toBe(true);
      const remote = material(label, 'Remote');
      expect(remote?.type, label).toBe('ShaderMaterial');
      const shader = resolveSubResourceRef(remote.data.shader, scenes.get(label).internalResources);
      expect(shader?.type, label).toBe('Shader');
      const uv = depthCoordinates(shader);
      for (const [u, v] of [
        [0.1, 0.15],
        [0.6, 0.75],
      ]) {
        const expected = label === 'remote' ? [0.5, 0.5] : [u + 0.3, v + 0.15];
        expect(sampleAt(uv, [u, v]), label).toEqual(expected.map((value) => expect.closeTo(value, 6)));
      }
    }
  });

  it('moves the flat quad and changes the billboard scale while both still fade', () => {
    expect(node('move', 'Flat').properties.transform.origin.z).toBeGreaterThan(0);
    expect(material('move', 'Flat').data.proximity_fade_enabled).toBe('true');
    expect(material('local', 'Wide').data.billboard_keep_scale).toBe('true');
    expect(material('scale', 'Wide').data.billboard_keep_scale).toBe('false');
    expect(material('scale', 'Wide').data.proximity_fade_enabled).toBe('true');
  });

  it('disables all three fades and restores them on the next save', () => {
    for (const name of ['Flat', 'Facing', 'Wide']) {
      expect(material('scale', name).data.proximity_fade_enabled, name).toBe('true');
      expect(material('plain', name).data.proximity_fade_enabled, name).toBe('false');
      expect(material('restore', name).data.proximity_fade_enabled, name).toBe('true');
    }
  });
});

it('refuses to overwrite a directory', () => {
  const input = join(root, 'input');
  mkdirSync(input);
  expect(() => writeProximityPlan(input)).toThrow(/EEXIST/);
});
