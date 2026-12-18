import { describe, expect, it } from 'vitest';
import { TscnParser } from '../parser/TscnParser';
import type { TscnScene } from '../parser/types';
import { resolveLiveEntry, type LiveTreeContext } from './liveSceneTree';
import { collectLiveNodes, type LiveTreeEntry } from './testing/liveTreeNodes';
import { contextOver } from './liveSceneTree.testkit';

const KID = `[gd_scene format=3]

[node name="Kid" type="Node3D"]

[node name="Arm" type="Node3D" parent="."]
`;

const MAIN = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://kid.tscn" id="kid"]

[node name="Main" type="Node3D"]

[node name="K0" parent="." instance=ExtResource("kid")]

[node name="K0" parent="." instance=ExtResource("kid")]
`;

const parse = (text: string): TscnScene => new TscnParser().parse(text);

/** The context of `main`, with the kid scene cached. */
function contextWithKid(main: TscnScene): LiveTreeContext {
  return contextOver(main, { 'res://kid.tscn': parse(KID) });
}

function walk(main: TscnScene, ctx: LiveTreeContext): LiveTreeEntry[] {
  return collectLiveNodes(main.nodes, ctx, () => true);
}

describe('the child groups of a context', () => {
  it('give a second walk the nodes of the first', () => {
    const main = parse(MAIN);
    const ctx = contextWithKid(main);
    const first = walk(main, ctx);

    const second = walk(main, ctx);

    second.forEach((entry, i) => expect(entry.node).toBe(first[i]!.node));
  });

  it('give a path question the node a walk gave', () => {
    const main = parse(MAIN);
    const ctx = contextWithKid(main);
    const walked = walk(main, ctx).find((entry) => entry.path === 'Main/K0')!;

    expect(resolveLiveEntry('Main/K0', main.nodes, ctx)!.node).toBe(walked.node);
  });

  it('hold only the later of two siblings of one name, the one that enters the tree', () => {
    const main = parse(MAIN);
    const entries = walk(main, contextWithKid(main)).filter((entry) => entry.path.startsWith('Main/K0'));

    expect(entries.map((entry) => entry.path)).toEqual(['Main/K0', 'Main/K0/Arm']);
  });
});
