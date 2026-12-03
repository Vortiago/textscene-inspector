import { describe, expect, it } from 'vitest';
import { loaderServing } from '../testing/servingResourceLoader';
import { busServing } from '../testing/servingFileBus';
import { looseDeclaredPath } from '../resPath';
import { ResourceLoader } from '../ResourceLoader';
import type { LoadOutcome } from './loadOutcome';

const ATLAS_SCENE = `[gd_scene format=3]
[ext_resource type="Texture2D" path="res://art/icon.png" id="1"]
[sub_resource type="AtlasTexture" id="a"]
atlas = ExtResource("1")
[node name="Root" type="Node2D"]
`;

const FAILING_TRES = `[gd_resource type="AtlasTexture" format=3]
[ext_resource type="Texture2D" path="res://art/icon.png" id="1"]
[resource]
atlas = ExtResource("1")
`;

async function outcomeOf(loader: ResourceLoader, path: string): Promise<LoadOutcome> {
  const loaded = loader.eventBus.once<LoadOutcome>('loadoutcome', 'loaded', path, 2000);
  loader.loadOutcomes.request(path);
  return loaded;
}

describe('ResourceLoader.loadOutcomes', () => {
  it('checks a loose parent texture’s own import sidecar even when the root holds a namesake', async () => {
    const main = 'res://main.tscn';
    const icon = '../art/icon.png';
    const files = {
      [main]: ATLAS_SCENE.replace('res://art/icon.png', icon),
      'res://icon.png': 'decoy',
      [icon]: 'texture',
      [icon + '.import']: '[remap]\nimporter="texture"\ntype="CompressedTexture2D"\nvalid=false\n',
    };
    const loader = loaderServing(files);
    loader.fileEventBus!.getProvider().resolveDeclaredPath = looseDeclaredPath;
    expect(await outcomeOf(loader, main)).toEqual({
      isFailed: true,
      chain: [main, icon],
      cause: 'unimported',
    });
    files[icon + '.import'] = files[icon + '.import']!.replace('valid=false', 'valid=true');
    loader.provideFile(icon + '.import');
    expect(await outcomeOf(loader, main)).toEqual({ isFailed: false });
  });

  it('fails a scene whose [sub_resource] reads a missing file', async () => {
    const loader = loaderServing({ 'res://main.tscn': ATLAS_SCENE });

    expect(await outcomeOf(loader, 'res://main.tscn')).toEqual({
      isFailed: true,
      chain: ['res://main.tscn', 'res://art/icon.png'],
      cause: 'missing',
    });
  });

  it('loads a scene whose missing image has an import sidecar', async () => {
    const loader = loaderServing({ 'res://main.tscn': ATLAS_SCENE, 'res://art/icon.png.import': '' });

    expect(await outcomeOf(loader, 'res://main.tscn')).toEqual({ isFailed: false });
  });

  it('fails a scene whose image has a sidecar of a failed import', async () => {
    const loader = loaderServing({
      'res://main.tscn': ATLAS_SCENE,
      'res://art/icon.png': 'not a png',
      'res://art/icon.png.import': '[remap]\nimporter="texture"\ntype="CompressedTexture2D"\nvalid=false\n',
    });

    expect(await outcomeOf(loader, 'res://main.tscn')).toEqual({
      isFailed: true,
      chain: ['res://main.tscn', 'res://art/icon.png'],
      cause: 'unimported',
    });
  });

  it('fails a scene whose [sub_resource] reads a .tres with no [gd_resource] header', async () => {
    const loader = loaderServing({
      'res://main.tscn': ATLAS_SCENE.replace('res://art/icon.png', 'res://atlas.tres'),
      'res://atlas.tres': '[resource]\natlas = null\n',
    });

    expect(await outcomeOf(loader, 'res://main.tscn')).toMatchObject({
      chain: ['res://main.tscn', 'res://atlas.tres'],
      cause: 'unparsed',
    });
  });

  it.each([
    ['res://child.tscn', '[gd_scene format=5]\n[node name="Child" type="Node2D"]'],
    ['res://child.tres', '[gd_resource type="Resource" format=5]\n[resource]'],
  ])('fails a scene whose [sub_resource] reads %s saved with a newer format', async (path, text) => {
    const loader = loaderServing({
      'res://main.tscn': ATLAS_SCENE.replace('res://art/icon.png', path),
      [path]: text,
    });

    expect(await outcomeOf(loader, 'res://main.tscn')).toEqual({
      isFailed: true,
      chain: ['res://main.tscn', path],
      cause: 'unparsed',
    });
  });

  it('fails a scene whose [sub_resource] reads a headerless .tscn', async () => {
    const path = 'res://child.tscn';
    const loader = loaderServing({
      'res://main.tscn': ATLAS_SCENE.replace('res://art/icon.png', path),
      [path]: '[node name="Child" type="Node2D"]',
    });

    expect(await outcomeOf(loader, 'res://main.tscn')).toEqual({
      isFailed: true,
      chain: ['res://main.tscn', path],
      cause: 'unparsed',
    });
  });

  it('claims no failure for a listed .tres the host could not read', async () => {
    const { bus, provider } = busServing({
      'res://main.tscn': ATLAS_SCENE.replace('res://art/icon.png', 'res://atlas.tres'),
      'res://atlas.tres': FAILING_TRES,
    });
    const loadResource = provider.loadResource.bind(provider);
    provider.loadResource = (path, type) =>
      path === 'res://atlas.tres' ? Promise.reject(new Error('host read failed')) : loadResource(path, type);
    const loader = new ResourceLoader(bus);
    loader.setProvider(provider);

    const settled = loader.eventBus.once('loadoutcome', 'failed', 'res://main.tscn', 2000);
    loader.loadOutcomes.request('res://main.tscn');
    await settled.catch(() => {});

    expect(loader.loadOutcomes.getCached('res://main.tscn')?.isFailed).not.toBe(true);
  });

  it('fails a scene through the .tres its [sub_resource] reads', async () => {
    const loader = loaderServing({
      'res://main.tscn': ATLAS_SCENE.replace('res://art/icon.png', 'res://atlas.tres'),
      'res://atlas.tres': FAILING_TRES,
    });

    expect(await outcomeOf(loader, 'res://main.tscn')).toMatchObject({
      chain: ['res://main.tscn', 'res://atlas.tres', 'res://art/icon.png'],
    });
  });

  it('loads the scene again once the missing file appears', async () => {
    const files: Record<string, string> = { 'res://main.tscn': ATLAS_SCENE, 'res://art/other.png': '' };
    const loader = loaderServing(files);
    await outcomeOf(loader, 'res://main.tscn');

    files['res://art/icon.png'] = '';
    loader.provideFile('res://art/icon.png');

    expect(await outcomeOf(loader, 'res://main.tscn')).toEqual({ isFailed: false });
  });
});
