import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished } from 'vitest';
import { TscnParser } from '../../packages/textscene-core/src/parser/TscnParser.ts';
import {
  resolveExtResourcePath,
  resolveSubResourceRef,
} from '../../packages/textscene-core/src/resources/SubResourceResolver.ts';
import { parseColorOrUndefined } from '../../packages/textscene-core/src/utils/colorParser.ts';
import { parsedShader } from '../../packages/textscene-core/src/shaders/language/parseShader.ts';
import { spatialPipeline } from '../../packages/textscene-core/src/shaders/spatial/spatialPipeline.ts';
import { withEditPlan } from './editPlan.mjs';
import { writePrepassPlan } from './prepassPlan.mjs';

function directory() {
  const root = mkdtempSync(join(tmpdir(), 'prepass-plan-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function replay(check, effect) {
  const root = directory();
  return withEditPlan(writePrepassPlan(join(root, 'input'), effect), join(root, 'results'), check);
}

function readers(scene, workspace) {
  const { nodes, internalResources, externalResources } = new TscnParser().parse(readFileSync(scene, 'utf8'));
  const node = (name) => nodes[0].children.find((child) => child.name === name).rawProperties;
  const resource = (ref) => resolveSubResourceRef(ref, internalResources).data;
  const ssao = resource(node('WorldEnvironment').environment).ssao_enabled === 'true';
  const material = resource(resource(node('ReadNormals').mesh).material);
  const path = resolveExtResourcePath(material.shader, externalResources);
  expect(path).toBe('res://reader.gdshader');
  const { tree } = parsedShader(readFileSync(join(workspace, path.slice('res://'.length)), 'utf8'));
  const shader = spatialPipeline(tree).buffersRead.has('hint_normal_roughness_texture');
  const roughness = Number(resource(resource(node('Floor').mesh).material).roughness);
  return { ssao, shader, roughness };
}

it('switches between the two readers, changes the floor and restores both readers', () =>
  replay(({ scene, changes, workspace }) => {
    const seen = [readers(scene, workspace)];
    for (const { file, contents } of changes) {
      writeFileSync(file, contents);
      seen.push(readers(scene, workspace));
    }
    expect(seen).toEqual([
      { ssao: true, shader: true, roughness: 0.5 },
      { ssao: true, shader: false, roughness: 0.5 },
      { ssao: false, shader: false, roughness: 0.5 },
      { ssao: false, shader: true, roughness: 0.5 },
      { ssao: false, shader: true, roughness: 1 },
      { ssao: true, shader: true, roughness: 0.5 },
    ]);
  }));

it('writes both dependencies and returns the shader and scene to their opening bytes', () =>
  replay(({ scene, changes, workspace }) => {
    const shader = join(workspace, 'reader.gdshader');
    const originals = [readFileSync(scene), readFileSync(shader)];
    expect(readFileSync(join(workspace, 'unit-mesh-instance-3d-skinned-ribbon.tscn')).length).toBeGreaterThan(
      0
    );
    expect(changes.map(({ file }) => file)).toEqual([shader, scene, shader, scene, scene]);
    for (const { file, contents } of changes) writeFileSync(file, contents);
    expect([readFileSync(scene), readFileSync(shader)]).toEqual(originals);
  }));

it.each([
  ['ssr', 'Box'],
  ['ssil', 'Cube'],
])('moves and recolours the object with %s enabled, then restores the file', (effect, name) =>
  replay(({ scene, changes }) => {
    function subject(contents) {
      const { nodes, internalResources } = new TscnParser().parse(contents.toString());
      const node = (key) => nodes[0].children.find((child) => child.name === key);
      const resource = (ref) => resolveSubResourceRef(ref, internalResources).data;
      const environment = resource(node('WorldEnvironment').rawProperties.environment);
      expect(environment[effect + '_enabled']).toBe('true');
      const box = node(name);
      const material = resource(box.rawProperties['surface_material_override/0']);
      const colour = parseColorOrUndefined(material.albedo_color);
      expect(colour).toBeDefined();
      return { x: box.properties.transform.origin.x, colour };
    }
    const original = readFileSync(scene);
    const start = subject(original);
    expect(changes.map(({ file }) => file)).toEqual([scene, scene, scene]);
    const [move, recolour, restore] = changes;
    const moved = subject(move.contents);
    const blue = subject(recolour.contents);
    expect(start.x).toBeLessThan(0);
    expect(moved.x).toBeGreaterThan(0);
    expect(moved.colour).toEqual(start.colour);
    expect(blue.x).toBe(moved.x);
    expect(blue.colour.b).toBeGreaterThan(Math.max(moved.colour.b, blue.colour.r, blue.colour.g));
    expect(restore.contents).toEqual(original);
  }, effect)
);

it('refuses to overwrite a previous replay', () => {
  const path = join(directory(), 'used');
  mkdirSync(path);
  expect(() => writePrepassPlan(path)).toThrow(/EEXIST/);
});
