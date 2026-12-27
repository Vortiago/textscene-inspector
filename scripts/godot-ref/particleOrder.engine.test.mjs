import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { needsOrderedEmissions, stageParticleProbe } from './particleOrder.mjs';
import { projectConfig, RENDER_BUDGET_MS, runGodot } from './run.mjs';

describe('staged projects that can link sub-emitters', { timeout: RENDER_BUDGET_MS }, () => {
  let work;
  beforeEach(async () => {
    work = await mkdtemp(join(tmpdir(), 'particle-order-'));
    await stage('project.godot', projectConfig([], { width: 64, height: 64 }));
    await stage(
      '__ref_main.tscn',
      scene(
        '[ext_resource type="Script" path="res://__ref_bootstrap.gd" id="1"]',
        'script = ExtResource("1")'
      )
    );
    await stageParticleProbe(work);
  });
  afterEach(() => rm(work, { recursive: true }));

  async function stage(name, text) {
    const path = join(work, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
  }

  const detect = (options = {}) =>
    needsOrderedEmissions(runGodot, work, 'res://main.tscn', {
      hostCalls: [],
      previews: true,
      inGame: false,
      writes: [],
      ...options,
    });

  const scene = (header = '', properties = '') =>
    `[gd_scene format=3]\n${header}\n[node name="Snow" type="GPUParticles3D"]\n${properties}\n`;
  const external = (path, type = 'PackedScene') =>
    scene(`[ext_resource type="${type}" path="${path}" id="1"]`);
  const linked = scene('', 'sub_emitter = NodePath("../Burst")');

  it('leaves a scene with ordinary emitters and light edits on the normal worker count', async () => {
    await stage('main.tscn', scene());
    await stage('other.tscn', linked);
    await stage('mesh.res', Buffer.from('RSRC'));
    await stage('tool.gd', '@tool\nextends Node');
    await stage('.godot/imported/level.glb-123.scn', Buffer.from('RSRC'));
    const hostCalls = [{ path: 'Sun', property: 'light_energy', text: '2' }, { settle: true }];
    expect(detect({ hostCalls })).toBe(false);
  });

  it('counts a link in an instanced scene below the root', async () => {
    await stage('main.tscn', external('res://fx/trail.tscn'));
    await stage('fx/trail.tscn', external('burst.escn'));
    await stage('fx/burst.escn', linked);
    expect(detect()).toBe(true);
    await stage('fx/burst.escn', scene());
    expect(detect()).toBe(false);
  });

  it('uses the fallback path of a UID that Godot has not imported', async () => {
    await stage(
      'main.tscn',
      scene('[ext_resource type="PackedScene" uid="uid://rdmo3qcxjqg5" path="res://fx/burst.tscn" id="1"]')
    );
    await stage('fx/burst.tscn', linked);
    expect(detect()).toBe(true);
    await stage('fx/burst.tscn', scene());
    expect(detect()).toBe(false);
  });

  it('follows a moved scene by its imported UID before the fallback path', async () => {
    const uid = 'uid://rdmo3qcxjqg5';
    await stage(
      'main.tscn',
      scene(`[ext_resource type="PackedScene" uid="${uid}" path="res://old.tscn" id="1"]`)
    );
    await stage('old.tscn', scene());
    await stage('moved.tscn', linked.replace('format=3', `format=3 uid="${uid}"`));
    const result = runGodot(['--headless', '--path', work, '--import'], { display: false });
    expect(result.status, result.stderr).toBe(0);
    expect(detect()).toBe(true);
  });

  it('keeps the answer when a game silences stdout and stderr', async () => {
    const config = projectConfig([], { width: 64, height: 64 });
    await stage(
      'project.godot',
      config + '\napplication/run/disable_stdout=true\napplication/run/disable_stderr=true\n'
    );
    await stage('main.tscn', linked);
    expect(detect()).toBe(true);
  });

  it('finds a link that spans two reads after a large resource', async () => {
    const padding = ';'.repeat(64 * 1024 - scene().length - 4);
    await stage('main.tscn', scene() + padding + '\nsub_emitter = NodePath("../Burst")');
    expect(detect()).toBe(true);
  });

  it('counts opaque resources whose properties the harness cannot inspect', async () => {
    await stage('main.tscn', external('res://fx/burst.scn'));
    await stage('fx/burst.scn', Buffer.from('RSRC'));
    expect(detect()).toBe(true);
  });

  it.each([
    ['setting a link', { path: 'Trail', property: 'sub_emitter', text: 'NodePath("../Burst")' }],
    [
      'attaching a script',
      { path: 'Trail', property: 'script', text: 'Object(GDScript, "script/source": "extends Node")' },
    ],
    [
      'loading an external resource',
      { path: 'Trail', property: 'effect', text: 'Resource("res://fx.tres")' },
    ],
    ['calling a method', { path: 'Trail', method: 'connect_burst', args: [] }],
  ])('orders emissions before %s', async (_name, call) => {
    await stage('main.tscn', scene());
    expect(detect({ hostCalls: [call] })).toBe(true);
  });

  it.each(['RSRC', 'RSCC'])(
    'recognises a binary %s resource with a type-specific extension',
    async (header) => {
      await stage('main.tscn', external('res://link.anim', 'Animation'));
      await stage('link.anim', Buffer.from(header));
      expect(detect()).toBe(true);
    }
  );

  it('counts importers that produce scenes but leaves textures alone', async () => {
    await stage('main.tscn', external('res://source.custom'));
    await stage('source.custom', '');
    await stage('source.custom.import', '[remap]\ntype="PackedScene"\n');
    expect(detect()).toBe(true);
    await stage('main.tscn', external('res://colour.png', 'Texture2D'));
    await stage('colour.png', '');
    await stage('colour.png.import', '[remap]\ntype="CompressedTexture2D"\n');
    expect(detect()).toBe(false);
    await stage(
      'colour.png.import',
      '[remap]\ntype="CompressedTexture2D"\n[params]\nimport_script/path="res://post.gd"\n'
    );
    expect(detect()).toBe(true);
  });

  it('counts a link from a constructor before the preview removes its script', async () => {
    await stage('main.tscn', external('res://trail.gd', 'Script'));
    await stage('trail.gd', 'extends GPUParticles3D\nfunc _init():\n    sub_emitter = NodePath("../Burst")');
    expect(detect()).toBe(true);
    expect(detect({ inGame: true })).toBe(true);
  });

  it('counts scripts that can create links when the scene enters the tree', async () => {
    await stage('main.tscn', external('res://fx/emitter.gd', 'Script'));
    await stage('fx/emitter.gd', 'extends Node');
    expect(detect()).toBe(false);
    expect(detect({ previews: false })).toBe(true);
    await stage('fx/emitter.gd', '@tool\nextends Node');
    expect(detect()).toBe(true);
    expect(detect({ inGame: true })).toBe(false);
  });

  it('counts an embedded script in a runtime capture', async () => {
    await stage('main.tscn', scene('[sub_resource type="GDScript" id="1"]\nscript/source = "extends Node"'));
    expect(detect()).toBe(false);
    expect(detect({ previews: false })).toBe(true);
  });

  it.each(['cs', 'gdc'])('counts opaque .%s scripts that can link emitters on construction', async (ext) => {
    await stage('main.tscn', external(`res://Player.${ext}`, 'Script'));
    await stage(`Player.${ext}`, '');
    expect(detect()).toBe(true);
    expect(detect({ inGame: true })).toBe(true);
  });

  it('counts autoloads when runtime scripts can create links', async () => {
    await stage('main.tscn', scene());
    const writes = [['autoload/Effects', '*res://fx.gd', '"*res://fx.gd"']];
    expect(detect({ previews: false, writes })).toBe(true);
  });
});
