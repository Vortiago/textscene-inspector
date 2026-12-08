/**
 * Deep overrides in `.tscn` sub-scenes, end to end on real scenes. The parser
 * anchors the node at its instance and `mergeInstanceRoot` grafts it at the
 * recorded sub-path, so the result is an ordinary `TscnNode` tree from there on.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { TscnParser } from '../parser/TscnParser';
import { mergeInstanceRoot } from './mergeInstanceRoot';
import type { LiveNode } from './liveNode';
import { nodeReference } from './reading/scopedReference';
import { staticSnapshot } from './reading/staticSnapshot.testkit';
import { NO_SCOPES } from './testing/noScopes';
import { TILE_SET } from './tileset/kind';

const SCENES = resolve(import.meta.dirname, '../../../../scenes');
const parse = (rel: string) => new TscnParser().parse(readFileSync(join(SCENES, rel), 'utf8'));

function find(nodes: readonly LiveNode[], name: string): LiveNode | undefined {
  for (const n of nodes) {
    if (n.name === name) return n;
    const found = find(n.children, name);
    if (found) return found;
  }
  return undefined;
}

describe('deep overrides through mergeInstanceRoot', () => {
  it('puts the pause menu’s extra Button inside the instanced menu, not beside it', () => {
    const host = parse('demos/2d/platformer/gui/pause_menu_singleplayer.tscn');
    const sub = parse('demos/2d/platformer/gui/pause_menu.tscn');

    const instanceNode = host.nodes[0]!;
    expect(instanceNode.children.map((c) => c.name)).toEqual(['SplitscreenButton']);
    expect(instanceNode.children[0]!.instanceSubPath).toBe('ColorRect/CenterContainer/VBoxContainer');

    const merged = mergeInstanceRoot(instanceNode, sub, NO_SCOPES)!;
    const box = find([merged], 'VBoxContainer')!;
    expect(box.children.map((c) => c.name)).toContain('SplitscreenButton');
    // And it is not also at the root, where an ignored sub-path would put it.
    expect(merged.children.map((c) => c.name)).not.toContain('SplitscreenButton');
  });

  it('carries the RPG opponent’s Body override through TWO nested instances', () => {
    // `Body` targets `Sprite2D/Pivot`, and `Sprite2D` is itself an instance, so
    // `Pivot` lives one scene deeper. The first merge re-anchors with the
    // remainder, and the second merge resolves it.
    const host = parse('demos/2d/role_playing_game/combat/combatants/opponent.tscn');
    const combatant = parse('demos/2d/role_playing_game/combat/combatants/combatant.tscn');
    const sprite = parse('demos/2d/role_playing_game/combat/combatants/sprites/sprite.tscn');

    const body = host.nodes[0]!.children.find((c) => c.name === 'Body')!;
    expect(body.instanceSubPath).toBe('Sprite2D/Pivot');
    expect(body.overridesExistingNode).toBe(true);

    const merged = mergeInstanceRoot(host.nodes[0]!, combatant, NO_SCOPES)!;
    const spriteNode = merged.children.find((c) => c.name === 'Sprite2D')!;
    expect(spriteNode.children.map((c) => c.name)).toContain('Body');
    expect(spriteNode.children.find((c) => c.name === 'Body')!.instanceSubPath).toBe('Pivot');

    const inner = mergeInstanceRoot(spriteNode, sprite, NO_SCOPES)!;
    const pivot = find([inner], 'Pivot')!;
    // One Body carrying the host's authored texture, not two of the same name.
    const bodies = pivot.children.filter((c) => c.name === 'Body');
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.rawProperties.texture).toBe(body.rawProperties.texture);
    // And the typed properties, which components read: merging the raw map alone
    // renders as if the override never existed.
    expect((bodies[0]!.properties as { texture?: string }).texture).toBe(body.rawProperties.texture);
  });

  it('stamps the host resource table onto a grafted node', () => {
    const host = parse('demos/2d/role_playing_game/combat/combatants/opponent.tscn');
    const sub = parse('demos/2d/role_playing_game/combat/combatants/combatant.tscn');

    const outer = { externalResources: host.externalResources, internalResources: host.internalResources };
    const content = { externalResources: sub.externalResources, internalResources: sub.internalResources };
    const merged = mergeInstanceRoot(host.nodes[0]!, sub, { outer, content })!;
    const timer = find([merged], 'Timer')!;

    // A node the host adds names ids of the outer table, of either kind, so the whole scope rides along.
    expect(timer.scope).toBe(outer);
  });

  it('replays resource writes after re-homing a TileSet with colliding IDs', () => {
    const parser = new TscnParser();
    const outer = parser.parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://base.tscn" id="base"]
[sub_resource type="TileSetAtlasSource" id="small"]
texture_region_size = Vector2i(4, 4)
[sub_resource type="TileSetAtlasSource" id="large"]
texture_region_size = Vector2i(16, 16)
[sub_resource type="TileSet" id="ts"]
sources/01 = SubResource("small")
sources/1 = SubResource("large")
sources/01 = SubResource("small")
[node name="Root" instance=ExtResource("base")]
tile_set = SubResource("ts")`);
    const content = parser.parse(`[gd_scene format=3]
[sub_resource type="TileSetAtlasSource" id="small"]
texture_region_size = Vector2i(32, 32)
[sub_resource type="TileSet" id="ts"]
sources/1 = SubResource("small")
[node name="Base" type="TileMapLayer"]
tile_set = SubResource("ts")`);

    const merged = mergeInstanceRoot(outer.nodes[0]!, content, { outer, content })!;
    const snapshot = staticSnapshot({});
    const read = snapshot.read(nodeReference(merged.rawProperties.tile_set, merged.scope!), TILE_SET);
    expect(read.value?.sources.get(1)?.textureRegionSize).toEqual({ x: 4, y: 4 });
  });

  it('folds the host override of a root child onto it, not beside it', () => {
    // `[node name="Health" parent="." index="0"]` overrides the combatant's own Health.
    const host = parse('demos/2d/role_playing_game/combat/combatants/opponent.tscn');
    const sub = parse('demos/2d/role_playing_game/combat/combatants/combatant.tscn');

    const merged = mergeInstanceRoot(host.nodes[0]!, sub, NO_SCOPES)!;

    expect(merged.children.filter((c) => c.name === 'Health')).toHaveLength(1);
    expect(merged.children.find((c) => c.name === 'Health')!.rawProperties.life).toBe('7');
  });
});
