import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';

import { NodeDispatcher } from '../../../r3f/NodeDispatcher';
import { COOKIE, cookieLoader } from './viewportPasses.testkit';
import { TscnParser } from '../../../parser/TscnParser';
import type { TscnNode } from '../../../parser/types';
import { ViewportTextureProvider } from '../../../r3f/contexts/ViewportTextureContext';
import {
  ViewportPassOrchestrator,
  ViewportPassProvider,
} from '../../../r3f/contexts/ViewportPassRegistryContext';
import { CanvasLighting2DProvider } from '../../../r3f/lighting2d/CanvasLighting2D';
import { mountedSlots, settleSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { StageCamera } from '../../../r3f/lighting2d/testing/stageCamera';
import { CanvasFrameDriver } from '../../../r3f/testing/CanvasFrameDriver';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { useCanvasModulateColor } from '../../../r3f/canvasModulate';

import '../../../r3f/nodes/index';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);
import { canvasColorSpaceOf } from '../../../r3f/canvasColorSpace';

const SCENE = `[gd_scene format=3]
[ext_resource type="Texture2D" path="${COOKIE}" id="1"]
[node name="Root" type="Node2D"]

[node name="Ground" type="Polygon2D" parent="."]
polygon = PackedVector2Array(0, 0, 100, 0, 100, 100)

[node name="Outer" type="PointLight2D" parent="."]
texture = ExtResource("1")

[node name="Viewport" type="SubViewport" parent="."]
render_target_update_mode = 4
size = Vector2i(200, 150)

[node name="Floor" type="Polygon2D" parent="Viewport"]
polygon = PackedVector2Array(0, 0, 200, 0, 200, 150, 0, 150)

[node name="Inner" type="PointLight2D" parent="Viewport"]
texture = ExtResource("1")

[node name="Tint" type="CanvasModulate" parent="Viewport"]
color = Color(0.4, 0.5, 0.85, 1)
`;

/** The root canvas as the stage mounts it: its light pass over the tint its nodes give, run each frame. */
function TintedStage({ nodes }: { nodes: readonly TscnNode[] }) {
  return (
    <CanvasFrameDriver>
      <CanvasLighting2DProvider
        space={canvasColorSpaceOf(false)}
        canvasModulate={useCanvasModulateColor(nodes)}
      >
        <NodeDispatcher nodes={nodes} />
      </CanvasLighting2DProvider>
    </CanvasFrameDriver>
  );
}

async function slotsOfEachCanvas() {
  const parsed = new TscnParser().parse(SCENE);
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack workspace="2d" loader={cookieLoader()} scene={parsed} source={SCENE}>
      <ViewportTextureProvider>
        <ViewportPassProvider>
          <StageCamera />
          <TintedStage nodes={parsed.nodes} />
          <ViewportPassOrchestrator />
        </ViewportPassProvider>
      </ViewportTextureProvider>
    </SceneStack>
  );
  await settleLoads();
  await renderer.advanceFrames(1, 16);
  await settleSlots();
  // Ground spans 100 px and Floor 200: the slot of each canvas, told by the polygon it draws.
  const reach = (slot: ReturnType<typeof mountedSlots>[number]) =>
    Math.max(
      ...slot.commands
        .flatMap((command) => (command.kind === 'mesh' ? command.arrays.points : []))
        .map((point) => point.x)
    );
  const [ground, floor] = [100, 200].map((width) => mountedSlots().find((slot) => reach(slot) === width)!);
  return { ground: ground!.lighting!, floor: floor!.lighting! };
}

// viewport.cpp:5345
describe('a SubViewport with 2D content', () => {
  it('lights its own canvas with the lights inside it and no other', async () => {
    const { floor } = await slotsOfEachCanvas();

    expect(floor.lights).toHaveLength(1);
    expect(floor.rows.lights.size).toBe(1);
  });

  it('leaves the lights inside it off the canvas around it', async () => {
    const { ground, floor } = await slotsOfEachCanvas();

    expect(ground.lights).toHaveLength(1);
    expect(ground.rows.lights.size).toBe(1);
    expect(ground.rows).not.toBe(floor.rows);
  });
});
