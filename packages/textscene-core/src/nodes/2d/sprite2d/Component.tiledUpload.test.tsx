/**
 * Sprite2D over a sheet large enough to upload in bands: a frame change moves the
 * UV window over the same pixels, so it neither restarts the upload nor copies a
 * row twice, and the sprite draws even while its frame changes every frame.
 */
import { describe, expect, it, vi } from 'vitest';
import { parseSprite2D } from './parser';
import { Sprite2D } from './Component';
import {
  mountSheetSprite,
  SHEET_BANDS,
  SHEET_HEIGHT,
  SHEET_REF,
} from '../../../r3f/tiledUpload/tiledSheet.testkit';
import { onlySlot, settleSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import { CanvasTextureBinding } from '../../../shaders/canvas/canvasTexture';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const HFRAMES = 4;
const SHEET_WIDTH = 4096;

function spriteAt(frame: number, texture = SHEET_REF) {
  const heading = { type: 'node', attributes: { type: 'Sprite2D', name: 'S' } };
  const properties = parseSprite2D(heading, {
    texture,
    hframes: String(HFRAMES),
    frame: String(frame),
  });
  return <Sprite2D node={{ rawProperties: {}, name: 'S', type: 'Sprite2D', children: [], properties }} />;
}

describe('Sprite2D over a sheet that uploads in bands', () => {
  it('uses one copy for a shared diffuse, normal and specular map with the same sampler', async () => {
    const sprite = await mountSheetSprite(
      (frame) => spriteAt(frame, 'SubResource("Canvas")'),
      [
        {
          id: 'Canvas',
          type: 'CanvasTexture',
          data: { diffuse_texture: SHEET_REF, normal_texture: SHEET_REF, specular_texture: SHEET_REF },
        },
      ]
    );
    await settleSlots();
    for (let frame = 0; frame < SHEET_BANDS * 3; frame++) await sprite.tick();
    expect(onlySlot().canvasTexture?.slot.normalTexture).toBeTruthy();
    expect(sprite.gpu.rowsCopied()).toBe(SHEET_HEIGHT);
  });

  it('fills the sampled canvas view once without a second upload for the unused mesh view', async () => {
    const bind = vi.spyOn(CanvasTextureBinding.prototype, 'bind');
    try {
      const sprite = await mountSheetSprite(spriteAt);
      for (let frame = 0; frame < 2 * SHEET_BANDS; frame++) {
        await sprite.tick();
        await sprite.showFrame(frame % HFRAMES);
      }
      const views = bind.mock.contexts.flatMap((binding) =>
        binding instanceof CanvasTextureBinding ? binding.boundTextures : []
      );
      const sampled = views.find((view) => (view.image as { width: number }).width === SHEET_WIDTH);
      expect(sampled).toBeDefined();
      const storage = sprite.gpu.storageOf(sampled!);
      expect(storage?.writesPerRow.every((count) => count === 1)).toBe(true);
      expect(sprite.gpu.rowsCopied()).toBe(SHEET_HEIGHT);
    } finally {
      bind.mockRestore();
    }
  });

  it('draws the sheet while its frame changes every frame', async () => {
    const sprite = await mountSheetSprite(spriteAt);
    for (let frameIndex = 1; frameIndex <= SHEET_BANDS; frameIndex += 1) {
      await sprite.tick();
      await sprite.showFrame(frameIndex % HFRAMES);
    }
    await sprite.tick();

    expect(onlySlot().texture).not.toBeNull();
  });

  it("shows the new frame's window over the uploaded sheet, with no copy", async () => {
    const sprite = await mountSheetSprite(spriteAt);
    for (let band = 0; band < SHEET_BANDS; band += 1) await sprite.tick();
    await sprite.showFrame(2);
    await sprite.tick();

    const [command] = onlySlot().commands;
    const { source } = command?.kind === 'rect' ? command.region : { source: null };
    expect([source?.x, source?.w]).toEqual([(2 * SHEET_WIDTH) / HFRAMES, SHEET_WIDTH / HFRAMES]);
    expect(sprite.gpu.rowsCopied()).toBe(SHEET_HEIGHT);
  });
});
