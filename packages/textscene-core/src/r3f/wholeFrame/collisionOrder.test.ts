import { describe, expect, it } from 'vitest';
import type { GlDraw } from './glDraws.testkit';
import { cameraOnScene, mountWholeFrame, WHOLE_FRAME_TIMEOUT } from './wholeFrame.testkit';

const RESOURCES = `[gd_scene format=3]

[sub_resource type="BoxShape3D" id="Box"]

[sub_resource type="ConcavePolygonShape3D" id="Triangle"]
data = PackedVector3Array(-1, -1, 0, 0, 1, 0, 1, -1, 0)

[sub_resource type="StandardMaterial3D" id="Glass"]
transparency = 1
render_priority = -126

[sub_resource type="QuadMesh" id="Quad"]
material = SubResource("Glass")

[node name="Root" type="StaticBody3D"]
`;

const nodeAt = (z: number, type: string, line: string) => `
[node name="At${z}" type="${type}" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, ${z})
${line}
`;

const shapeAt = (z: number, id: string) => nodeAt(z, 'CollisionShape3D', `shape = SubResource("${id}")`);

/** What each draw of `GL_LINES` or `GL_TRIANGLES` is, by its vertex count. */
const DRAWN: Record<string, string> = {
  '1 24': 'box lines',
  '4 36': 'box faces',
  '1 6': 'triangle lines',
  '4 3': 'triangle faces',
  '4 6': 'glass quad',
};

function drawnBy({ call }: GlDraw): string {
  // drawArrays(mode, first, count) and drawElements(mode, count, type, offset).
  const count = call[0] === 'drawArrays' ? call[3] : call[2];
  return DRAWN[`${call[1]} ${count}`] ?? `unknown ${call.join(' ')}`;
}

async function collisionDrawsOf(nodes: string): Promise<string[]> {
  const frame = await mountWholeFrame(RESOURCES + nodes, { show: { collisions: true } });
  const camera = cameraOnScene();
  frame.renderer.render(frame.scene, camera);
  const draws = frame.recorder.drawsOf(() => frame.renderer.render(frame.scene, camera));
  await frame.unmount();
  return draws.filter(({ state }) => state.blendFuncSeparate !== undefined).map(drawnBy);
}

describe('the debug meshes of collision shapes', () => {
  // render_forward_clustered.cpp:4147-4148
  it(
    'draw the faces before the lines, one shape after the other from the farthest',
    async () => {
      const draws = await collisionDrawsOf(shapeAt(2, 'Box') + shapeAt(-2, 'Triangle'));
      expect(draws).toEqual(['triangle faces', 'triangle lines', 'box faces', 'box lines']);
    },
    WHOLE_FRAME_TIMEOUT
  );

  // scene_tree.cpp:1027
  it(
    'draw before a farther surface of a higher priority',
    async () => {
      const glass = nodeAt(-2, 'MeshInstance3D', 'mesh = SubResource("Quad")');
      const draws = await collisionDrawsOf(shapeAt(0, 'Box') + glass);
      expect(draws).toEqual(['box faces', 'box lines', 'glass quad']);
    },
    WHOLE_FRAME_TIMEOUT
  );
});
