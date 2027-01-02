import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it, onTestFinished } from 'vitest';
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
    '[sub_resource type="BoxMesh" id="BoxMesh_bar"]\nsize = Vector3(1,2,3)\n' +
      Array.from({ length: 11 }, (_, i) => `[node name="B${i}"]\nmesh = SubResource("BoxMesh_bar")\n`).join(
        ''
      ) +
      '[node name="Sun" type="DirectionalLight3D" parent="."]\nshadow_enabled = true\n'
  );
  return { root, main, bars, out: join(root, 'replay') };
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
    const bars = readFileSync(join(out, 'unique.tscn'), 'utf8');
    expect(new Set(bars.match(/subdivide_width = \d+/g)).size).toBe(11);
    expect(bars.match(/size = Vector3/g)).toHaveLength(11);
    expect(new Set(bars.match(/mesh = SubResource\("[^"]+"\)/g)).size).toBe(11);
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
      expect(scene.match(/material_override = /g)).toHaveLength(6);
      expect(scene.match(/mesh = SubResource/g)).toHaveLength(11);
      expect(scene).toContain('omni_shadow_mode = ' + mode);
      expect(scene).toContain('MODEL_MATRIX');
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
