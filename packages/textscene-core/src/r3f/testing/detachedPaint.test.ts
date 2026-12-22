import { describe, expect, it } from 'vitest';
import '../sceneLiveTree';
import { TscnParser } from '../../parser/TscnParser';
import type { TscnNode } from '../../parser/types';
import { canvasPaintPass, type CanvasItemPaint } from '../canvasItemPass/canvasItemPaint';
import type { PaintFrame } from '../canvasItemPass/nodePaint';
import { paintRoomOf } from '../canvasItemPass/paintRoom';
import { liveTreeOf } from '../liveSceneTree';
import { contextOver, runPass } from '../liveSceneTree.testkit';
import { DETACHED_PAINT } from './detachedPaint';
import '../nodes/index';

/** The paint of every node under `roots`, each front child in the frame its parent draws in. */
function detachedPaintOf(roots: readonly TscnNode[]): Map<string, CanvasItemPaint> {
  const paints = new Map<string, CanvasItemPaint>();
  const visit = (frame: PaintFrame, node: TscnNode, path: string): void => {
    const paint = DETACHED_PAINT.nodePaint(frame, node);
    paints.set(path, paint);
    for (const child of paintRoomOf(node.type).frontChildren?.(node) ?? []) {
      visit(frame, child, `${path}/${child.name}`);
    }
    const { children } = DETACHED_PAINT.childFrames(frame, node, paint);
    node.children.forEach((child, index) => visit(children[index]!, child, `${path}/${child.name}`));
  };
  DETACHED_PAINT.rootFrames(roots).forEach((frame, index) => visit(frame, roots[index]!, roots[index]!.name));
  return paints;
}

const LAYERS = 'layer_0/name = "a"\nlayer_1/name = "b"\n';
const TILE_MAPS = {
  'at the root': `[node name="Map" type="TileMap"]\n${LAYERS}
[node name="Child" type="Node2D" parent="."]
`,
  'that is a child': `[node name="Root" type="Node2D"]

[node name="Before" type="Node2D" parent="."]

[node name="Map" type="TileMap" parent="."]\n${LAYERS}
[node name="Child" type="Node2D" parent="Map"]

[node name="After" type="Node2D" parent="."]
`,
  'that clips its children': `[node name="Map" type="TileMap"]\nclip_children = 2\n${LAYERS}
[node name="Child" type="Node2D" parent="."]
`,
  'with its default layer': `[node name="Map" type="TileMap"]

[node name="Child" type="Node2D" parent="."]
`,
};

describe('the detached paint', () => {
  it.each(Object.entries(TILE_MAPS))('gives a TileMap %s the runs of the paint pass', (_, body) => {
    const scene = new TscnParser().parse(`[gd_scene format=3]\n\n${body}`);
    const pass = runPass(canvasPaintPass, liveTreeOf(scene.nodes, contextOver(scene, {})));
    expect(detachedPaintOf(scene.nodes)).toEqual(new Map(pass));
  });
});
