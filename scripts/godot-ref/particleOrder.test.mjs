import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { needsOrderedEmissions } from './particleOrder.mjs';

describe('staged projects that can link sub-emitters', () => {
  let work;
  beforeEach(async () => {
    work = await mkdtemp(join(tmpdir(), 'particle-order-'));
  });
  afterEach(() => rm(work, { recursive: true }));

  async function stage(name, text) {
    const path = join(work, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
  }

  const detect = (options = {}) =>
    needsOrderedEmissions(work, { hostCalls: [], previews: true, inGame: false, ...options });

  it('leaves a scene with ordinary emitters and light edits on the normal worker count', async () => {
    await stage('main.tscn', '[node name="Snow" type="GPUParticles3D"]');
    await stage('player.gd', 'extends Node');
    const hostCalls = [{ path: 'Sun', property: 'light_energy', text: '2' }, { settle: true }];
    expect(await detect({ hostCalls })).toBe(false);
  });

  it('counts a link in an instanced scene below the root', async () => {
    await stage('main.tscn', '[ext_resource type="PackedScene" path="res://fx/trail.tscn" id="1"]');
    await stage('fx/trail.tscn', 'sub_emitter = NodePath("../Burst")');
    expect(await detect()).toBe(true);
  });

  it('finds a link that spans two reads after a large resource', async () => {
    const padding = ';'.repeat(64 * 1024 - 5);
    await stage('main.tscn', padding + '\nsub_emitter = NodePath("../Burst")');
    expect(await detect()).toBe(true);
  });

  it('counts opaque resources whose properties the harness cannot inspect', async () => {
    await stage('fx/burst.scn', Buffer.from('RSRC'));
    expect(await detect()).toBe(true);
  });

  it.each([
    ['setting a link', { path: 'Trail', property: 'sub_emitter', text: 'NodePath("../Burst")' }],
    ['calling a method', { path: 'Trail', method: 'connect_burst', args: [] }],
  ])('orders emissions before %s', async (_name, call) => {
    expect(await detect({ hostCalls: [call] })).toBe(true);
  });

  it('counts scripts that can create links when the scene enters the tree', async () => {
    await stage('fx/emitter.gd', 'extends Node');
    expect(await detect({ previews: false })).toBe(true);
    await stage('fx/emitter.gd', '@tool\nextends Node');
    expect(await detect()).toBe(true);
    expect(await detect({ inGame: true })).toBe(false);
  });
});
