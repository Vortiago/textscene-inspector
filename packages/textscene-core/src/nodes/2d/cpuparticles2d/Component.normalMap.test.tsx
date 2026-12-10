import { beforeAll, describe, it, expect, vi } from 'vitest';
import './index';
import { CPUParticles2D } from './Component';
import { loadSimulate } from './simulateModule';
import { parsedNode } from '../../../parser/testing/parserKit';
import { CanvasWorkspaceProvider } from '../../../r3f/contexts/CanvasWorkspaceContext';
import {
  CANVAS_TEXTURE_REF,
  canvasTexture,
  describeCanvasTextureItem,
  renderOnLitCanvas,
} from '../../../r3f/testing/canvasTextureLighting';
import { onlySlot, settleSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import type { TscnInternalResource } from '../../../parser/types';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const QUARTER_TURN = '1.5707964';

function render(wrapper: TscnInternalResource, raw: Record<string, string> = {}) {
  const emitter = parsedNode(
    { type: 'CPUParticles2D', name: 'Fx' },
    { texture: CANVAS_TEXTURE_REF, amount: '1', explosiveness: '1', gravity: 'Vector2(0, 0)', ...raw }
  );
  return renderOnLitCanvas(
    <CanvasWorkspaceProvider workspace="2d">
      <CPUParticles2D node={emitter} />
    </CanvasWorkspaceProvider>,
    [wrapper]
  );
}

// The component loads this chunk lazily, so it lands before the first render.
beforeAll(loadSimulate);

// canvas.glsl:652-665, texture_storage.cpp:737
describeCanvasTextureItem('CPUParticles2D', render);

describe('the placement a CPUParticles2D draws at', () => {
  /** The placement of the multimesh inside the item, the identity when it has none. */
  async function placementOf(raw: Record<string, string>) {
    await render(canvasTexture({}), { rotation: QUARTER_TURN, ...raw });
    await settleSlots();
    const [command] = onlySlot().commands;
    return command?.kind === 'multimesh' ? command.transform : undefined;
  }

  // renderer_canvas_cull.cpp:267
  it('turns back the rotation of a global-coords emitter, which draws at the canvas transform', async () => {
    const placement = await placementOf({ local_coords: 'false' });
    // The inverse of a clockwise quarter turn: Godot's matrix columns (0, -1) and (1, 0).
    expect([placement?.a, placement?.b]).toEqual([expect.closeTo(0, 5), expect.closeTo(-1, 5)]);
  });

  it("keeps the emitter's own basis for a local-coords emitter", async () => {
    const placement = await placementOf({ local_coords: 'true' });
    expect(placement?.a ?? 1).toBeCloseTo(1, 5);
  });
});
