import { describe, expect, it } from 'vitest';
import '../r3f/sceneLiveTree';
import { openScene } from './openScene';
import { whenNodeLoads } from './whenNodeLoads';

const HUD =
  '[gd_scene format=3]\n[node name="Hud" type="Node2D"]\n[node name="Score" type="Node2D" parent="."]\n';
const WITH_HUD =
  '[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://hud.tscn" id="hud"]\n' +
  '[node name="Root" type="Node2D"]\n[node name="Hud" parent="." instance=ExtResource("hud")]\n';
const openWithHud = () =>
  openScene({
    source: WITH_HUD,
    provider: { loadResource: async (path) => (path === 'res://hud.tscn' ? HUD : null) },
  });

describe('whenNodeLoads', () => {
  it('resolves a node an instance seats once the scene loads that instance', async () => {
    const scene = openWithHud();
    expect(scene.getNodeOrNull('Hud/Score')).toBeNull();

    const node = await whenNodeLoads(scene, 'Hud/Score', new AbortController().signal);

    expect(node.path).toBe('/root/Root/Hud/Score');
  });

  it('rejects once the loads end without the node, as when its scene drops it', async () => {
    const scene = openWithHud();

    await expect(whenNodeLoads(scene, 'Hud/Gone', new AbortController().signal)).rejects.toThrow(
      'expected a node at "Hud/Gone" once the loads ended, got none'
    );
  });

  it('rejects with the reason the signal aborts with', async () => {
    const stopped = new AbortController();
    const waiting = whenNodeLoads(openWithHud(), 'Hud/Score', stopped.signal);

    stopped.abort(new Error('a new text came'));

    await expect(waiting).rejects.toThrow('a new text came');
  });
});
