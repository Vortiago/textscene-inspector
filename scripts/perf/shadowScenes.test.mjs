import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it, onTestFinished } from 'vitest';
import { TscnParser } from '../../packages/textscene-core/src/parser/TscnParser.ts';
import { parseVector3 } from '../../packages/textscene-core/src/parser/vectors.ts';
import { resolveSubResourceRef } from '../../packages/textscene-core/src/resources/SubResourceResolver.ts';
import { writeShadowScenes } from './shadowScenes.mjs';

function project() {
  const root = mkdtempSync(join(tmpdir(), 'shadow-demo-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const demo = join(root, 'demos/3d/occlusion_culling_mesh_lod');
  mkdirSync(demo, { recursive: true });
  const main = join(demo, 'node_3d.tscn');
  const rooms = Array.from({ length: 1024 }, (_, n) => `[node name="R${n}" parent="Rooms"]\n`).join('');
  writeFileSync(main, 'sky_mode = 2\n' + rooms + '[node name="Sun" parent="."]\n');
  writeFileSync(join(demo, 'room.glb'), 'geometry');
  mkdirSync(join(root, 'fixtures'));
  const bars = join(root, 'fixtures/unit-spatial-shader-lit-sun-shadow.tscn');
  writeFileSync(
    bars,
    '[gd_scene format=3]\n[sub_resource type="BoxMesh" id="BoxMesh_bar"]\nsize = Vector3(1,2,3)\n' +
      '[node name="Bars" type="Node3D"]\n' +
      Array.from(
        { length: 11 },
        (_, i) => `[node name="B${i}" type="MeshInstance3D" parent="."]\nmesh = SubResource("BoxMesh_bar")\n`
      ).join('') +
      '[node name="Sun" type="DirectionalLight3D" parent="."]\nshadow_enabled = true\n'
  );
  return { root, main, bars, out: join(root, 'replay') };
}

function readBars(scene) {
  const { nodes, internalResources } = new TscnParser().parse(scene);
  const bars = nodes[0].children
    .filter((node) => node.type === 'MeshInstance3D')
    .map((node) => node.rawProperties);
  const resource = (ref) => resolveSubResourceRef(ref, internalResources).data;
  expect(bars).toHaveLength(11);
  for (const bar of bars) {
    expect(parseVector3(resource(bar.mesh).size)).toMatchObject({ x: 1, y: 2, z: 3 });
    expect(bar.cast_shadow).not.toBe('0');
  }
  return { bars, resource, children: nodes[0].children };
}

describe('shadow workloads', () => {
  it('preserves the project resources and lights only the cut', () => {
    const { root, main, out } = project();
    writeShadowScenes(out, root);
    const scene = readFileSync(join(out, 'node_3d.tscn'), 'utf8');
    expect(scene.match(/parent="Rooms"/g)).toHaveLength(64);
    expect(scene).toContain('sky_mode = 0');
    expect(scene).toContain('name="Sun"');
    expect(readFileSync(join(out, 'room.glb'), 'utf8')).toBe('geometry');
    expect(readFileSync(main, 'utf8')).toContain('sky_mode = 2');
  });

  it('gives every bar a separate mesh with the same dimensions', () => {
    const { root, out } = project();
    writeShadowScenes(out, root);
    const { bars, resource } = readBars(readFileSync(join(out, 'unique.tscn'), 'utf8'));
    const meshes = bars.map((bar) => resource(bar.mesh));
    expect(new Set(meshes.map((mesh) => Number(mesh.subdivide_width))).size).toBe(11);
  });

  it('keeps both kinds of caster together under each omni mode', () => {
    const { root, out } = project();
    writeShadowScenes(out, root);
    const read = (name) => readFileSync(join(out, name + '.tscn'), 'utf8');
    expect(read('scissor')).toContain('ALPHA_SCISSOR_THRESHOLD');
    for (const [file, mode] of [
      ['cube', 1],
      ['halves', 0],
    ]) {
      const scene = read(file);
      const { bars, resource, children } = readBars(scene);
      const lights = children.filter((node) => node.type === 'OmniLight3D');
      expect(lights).toHaveLength(1);
      const light = lights[0].rawProperties;
      expect(light.shadow_enabled).toBe('true');
      expect(light.visible).not.toBe('false');
      expect(Number(light.omni_shadow_mode)).toBe(mode);
      const translated = bars.filter((bar) => bar.material_override);
      expect(translated).toHaveLength(6);
      expect(new Set(bars.map((bar) => bar.mesh)).size).toBe(1);
      for (const bar of translated) {
        const material = resource(bar.material_override);
        expect(resource(material.shader).code).toContain('MODEL_MATRIX');
      }
    }
  });

  it('refuses a changed input and never overwrites an existing directory', () => {
    const { root, main, out } = project();
    writeShadowScenes(out, root);
    expect(() => writeShadowScenes(out, root)).toThrow(/exist/);
    writeFileSync(main, 'sky_mode = 2');
    expect(() => writeShadowScenes(join(root, 'another'), root)).toThrow(/1024 rooms/);
  });
});
