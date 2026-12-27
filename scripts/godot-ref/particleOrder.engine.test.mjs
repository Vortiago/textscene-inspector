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
  const baseTrail =
    'class_name BaseTrail\nextends GPUParticles3D\nfunc _init():\n    sub_emitter = NodePath("../Burst")';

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
    ['loading a relative resource', { path: 'Trail', property: 'effect', text: 'Resource("fx.tres")' }],
    ['passing a resource address', { path: 'Trail', property: 'effect_path', text: '"res://fx.tres"' }],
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
    await stage('source.custom.import', '[remap]\ntype="Resource"\n');
    expect(detect()).toBe(true);
    await stage('main.tscn', external('res://colour.png', 'Texture2D'));
    expect(detect()).toBe(false);
    await stage('colour.png', '');
    await stage('colour.png.import', '[remap]\ntype="CompressedTexture2D"\n');
    expect(detect()).toBe(false);
    await stage(
      'colour.png.import',
      '[remap]\ntype="CompressedTexture2D"\n[params]\nimport_script/path="res://post.gd"\n'
    );
    expect(detect()).toBe(true);
  });

  it.each([
    ['constructor', 'extends Node\nfunc _init():\n    set("sub_" + "emitter", NodePath("../Burst"))'],
    ['direct link', 'extends GPUParticles3D\nvar child: NodePath:\n    set(path): sub_emitter = path'],
    ['native setter', 'extends GPUParticles3D\nvar child: NodePath:\n    set(path): set_sub_emitter(path)'],
    ['server call', 'extends Node\nvar particles = RenderingServer.particles_create()'],
    ['script created in memory', 'extends Node\nvar helper = GDScript.new()'],
    ['callable loader', 'extends Node\nvar loader = ResourceLoader.load'],
    ['parent script', 'extends "res://base_trail.gd"'],
    ['script class', 'extends BaseTrail'],
    ['preloaded helper', 'extends Node\nconst TRAIL = preload("res://base_trail.gd")'],
    ['loaded helper', 'extends Node\nvar trail = load("res://base_trail.gd")'],
    [
      'threaded request',
      'extends Node\nvar job = ResourceLoader.load_threaded_request("res://base_trail.gd")',
    ],
    ['threaded result', 'extends Node\nvar trail = ResourceLoader.load_threaded_get("res://base_trail.gd")'],
  ])('counts a %s before the preview removes its script', async (_name, source) => {
    await stage('main.tscn', external('res://trail.gd', 'Script'));
    await stage('base_trail.gd', baseTrail);
    await stage('trail.gd', source);
    expect(detect()).toBe(true);
    expect(detect({ inGame: true })).toBe(true);
  });

  it('ignores an ordinary method whose name starts like a constructor', async () => {
    await stage('main.tscn', external('res://panel.gd', 'Script'));
    await stage('panel.gd', 'extends Node\nfunc _init_ui():\n    pass');
    expect(detect()).toBe(false);
  });

  it('distinguishes other registered classes from the current script and longer identifiers', async () => {
    await stage('main.tscn', external('res://trail.gd', 'Script'));
    await stage('base_trail.gd', baseTrail);
    await stage('unicode_trail.gd', baseTrail.replace('BaseTrail', 'कणिका'));
    await stage('player.gd', 'class_name Player\nextends Node');
    await stage('trail.gd', 'class_name TestScene extends Node3D');
    const result = runGodot(['--headless', '--path', work, '--import'], { display: false });
    expect(result.status, result.stderr).toBe(0);
    expect(detect()).toBe(false);
    await stage('trail.gd', 'extends Node\nvar animation: AnimationPlayer');
    expect(detect()).toBe(false);
    await stage('trail.gd', 'extends Node\nvar trail = BaseTrail.new()');
    expect(detect()).toBe(true);
    await stage('trail.gd', 'extends Node\nvar trail = कणिका.new()');
    expect(detect()).toBe(true);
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

  it('counts embedded scripts even when the preview removes them after construction', async () => {
    await stage('main.tscn', scene('[sub_resource type="GDScript" id="1"]\nscript/source = "extends Node"'));
    expect(detect()).toBe(true);
    expect(detect({ previews: false })).toBe(true);
    expect(detect({ inGame: true })).toBe(true);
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

  it('rejects a headless pass that exits without writing an answer', async () => {
    await stage('__ref_main.tscn', scene());
    expect(() => detect()).toThrow(/could not check sub-emitters in res:\/\/main.tscn/);
  });
});
