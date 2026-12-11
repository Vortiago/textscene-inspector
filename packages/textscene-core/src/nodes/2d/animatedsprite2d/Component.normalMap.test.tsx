import { describe, it, expect, vi } from 'vitest';
import './index';
import { AnimatedSprite2D } from './Component';
import { parsedNode } from '../../../parser/testing/parserKit';
import { subResource } from '../../../testing/subResource';
import {
  CANVAS_TEXTURE_REF,
  FLAT_GREY_REF,
  canvasTexture,
  describeCanvasTextureItem,
  renderOnLitCanvas,
} from '../../../r3f/testing/canvasTextureLighting';
import { onlySlot, settleSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import type { TscnInternalResource } from '../../../parser/types';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const SPRITE_FRAMES = subResource('SpriteFrames', 'sf', {
  animations: `[{"frames": [{"duration": 1.0, "texture": ${CANVAS_TEXTURE_REF}}], "loop": true, "name": &"default", "speed": 5.0}]`,
});

function render(wrapper: TscnInternalResource) {
  const sprite = parsedNode({ type: 'AnimatedSprite2D', name: 'A' }, { sprite_frames: 'SubResource("sf")' });
  return renderOnLitCanvas(<AnimatedSprite2D node={sprite} />, [SPRITE_FRAMES, wrapper]);
}

// canvas.glsl:652-665, texture_storage.cpp:737
describeCanvasTextureItem('AnimatedSprite2D', render);

describe('AnimatedSprite2D stepping between normal-mapped frames', () => {
  const TWO_FRAMES = subResource('SpriteFrames', 'sf', {
    animations: `[{"frames": [{"duration": 1.0, "texture": SubResource("CanvasTexture_1")}, {"duration": 1.0, "texture": SubResource("CanvasTexture_2")}], "loop": true, "name": &"default", "speed": 5.0}]`,
  });
  const second = { ...canvasTexture({ normal_texture: FLAT_GREY_REF }), id: 'CanvasTexture_2' };

  it('stays normal-mapped while the next frame takes its own CanvasTexture', async () => {
    const sprite = (frame: string) =>
      parsedNode({ type: 'AnimatedSprite2D', name: 'A' }, { sprite_frames: 'SubResource("sf")', frame });
    const { update } = await renderOnLitCanvas(<AnimatedSprite2D node={sprite('0')} />, [
      TWO_FRAMES,
      canvasTexture({ normal_texture: FLAT_GREY_REF }),
      second,
    ]);
    await settleSlots();
    await update(<AnimatedSprite2D node={sprite('1')} />);
    await settleSlots();
    expect(onlySlot().canvasTexture?.slot.normalTexture).toBeDefined();
  });
});
