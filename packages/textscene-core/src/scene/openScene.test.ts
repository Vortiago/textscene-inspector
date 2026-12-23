import { looseDeclaredPath } from '../resources/resPath';
import { describe, expect, it, vi } from 'vitest';
import { openScene } from './openScene';
import type { ResourceProvider } from '../resources/ResourceProvider';
import { TscnParser } from '../parser/TscnParser';

const provider = {} as ResourceProvider;

const sceneOf = (rootName: string) => `[gd_scene format=3]

[node name="${rootName}" type="Node2D"]
`;

describe('openScene', () => {
  it('distinguishes disabled recording from an empty scene and resets only the selected scene', async () => {
    const left = openScene({ source: sceneOf('A'), provider });
    const right = openScene({ source: sceneOf('B'), provider });
    expect(left.jobs()).toBeNull();
    await left.recordJobs();
    expect(left.jobs()).toMatchObject({
      version: 1,
      revision: left.revision(),
      jobs: [],
      summary: { jobs: 0 },
    });
    expect(left.jobs()?.uploads).toBeUndefined();
    expect(right.jobs()).toBeNull();
    left.setSource(sceneOf('C'));
    expect(left.jobs(true)).toMatchObject({ revision: left.revision(), uploads: [] });
    await left.recordJobs(false);
    expect(left.jobs()).toBeNull();
  });

  it('ignores a pending start after stop or disposal and refuses a disposed scene', async () => {
    const scene = openScene({ source: sceneOf('A'), provider });
    await Promise.all([scene.recordJobs(), scene.recordJobs(false)]);
    expect(scene.jobs()).toBeNull();
    const start = scene.recordJobs();
    scene.dispose();
    await start;
    expect(scene.jobs()).toBeNull();
    await expect(scene.recordJobs()).rejects.toThrow(/disposed/);
  });

  it('parses the text into the scene graph of its root scene', () => {
    const scene = openScene({ source: sceneOf('Main'), provider, rootScenePath: 'res://main.tscn' });
    const { sceneGraph } = scene.parse();
    expect(sceneGraph?.scenes.get('res://main.tscn')?.nodes[0]?.name).toBe('Main');
  });

  it.each(['glb', 'gltf'])('opens a .%s root when the host supplies an empty source', (extension) => {
    const rootScenePath = `res://ship.${extension}`;
    const scene = openScene({ source: null, provider, rootScenePath });

    expect(scene.parse()).toEqual({ sceneGraph: null, error: null });
    scene.setSource('');
    expect(scene.parse().sceneGraph?.flattenedNodes[0]?.data).toMatchObject({
      type: 'Node3D',
      glbPath: rootScenePath,
    });
    scene.setSource(null);
    expect(scene.parse()).toEqual({ sceneGraph: null, error: null });
  });

  it('keeps the inline graph key while using an explicitly named project file as its origin', () => {
    const source =
      '[gd_scene format=3]\n[ext_resource type="StyleBoxFlat" path="skin.tres" id="skin"]\n[node name="Panel" type="Panel"]';
    const inline = openScene({ source, provider });
    const named = openScene({ source, provider, rootScenePath: 'res://__inline__.tscn' });
    expect(named.rootScenePath).toBe(inline.rootScenePath);
    const declared = (scene: typeof inline) =>
      scene.parse().sceneGraph!.scenes.get(scene.rootScenePath)!.externalResources[0]!.path;
    expect(declared(inline)).toBe('skin.tres');
    expect(declared(named)).toBe('res://skin.tres');
  });

  it('opens a loose workspace scene with its graph address and provider-relative parent reference', () => {
    const source =
      '[gd_scene format=3]\n[ext_resource type="Texture2D" path="../art/wood.png" id="wood"]\n[ext_resource type="StyleBoxFlat" path="res://../art/skin.tres" id="bad"]\n[node name="Sprite" type="Sprite2D"]';
    const scene = openScene({
      source,
      rootScenePath: 'res://scene.tscn',
      provider: { ...provider, resolveDeclaredPath: looseDeclaredPath },
    });
    expect(
      scene
        .parse()
        .sceneGraph?.scenes.get(scene.rootScenePath)
        ?.externalResources.map((r) => r.path)
    ).toEqual(['../art/wood.png', 'res://../art/skin.tres']);
  });

  it('parses the text once, however often a view reads it', () => {
    const parse = vi.spyOn(TscnParser.prototype, 'parse');
    const scene = openScene({ source: sceneOf('Main'), provider });
    scene.parse();
    scene.parse();
    expect(parse).toHaveBeenCalledTimes(1);
    parse.mockRestore();
  });

  it('replaces the parse when setSource gives a new text', () => {
    const scene = openScene({ source: sceneOf('Main'), provider });
    scene.setSource(sceneOf('Level'));
    expect(scene.parse().sceneGraph?.scenes.get(scene.rootScenePath)?.nodes[0]?.name).toBe('Level');
  });

  it('tells a subscriber when setSource replaces the parse', () => {
    const scene = openScene({ source: sceneOf('Main'), provider });
    const listener = vi.fn();
    scene.subscribe(listener);
    scene.setSource(sceneOf('Level'));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('keeps the parse when setSource gives the same text', () => {
    const scene = openScene({ source: sceneOf('Main'), provider });
    const first = scene.parse();
    scene.setSource(sceneOf('Main'));
    expect(scene.parse()).toBe(first);
  });

  it('answers an error for a text that holds no node', () => {
    const scene = openScene({ source: 'not a scene', provider });
    expect(scene.parse().error).toMatch(/could not extract any nodes/);
  });

  it('tells no subscriber after dispose', () => {
    const scene = openScene({ source: sceneOf('Main'), provider });
    const listener = vi.fn();
    scene.subscribe(listener);
    scene.dispose();
    scene.setSource(sceneOf('Level'));
    expect(listener).not.toHaveBeenCalled();
  });
});
