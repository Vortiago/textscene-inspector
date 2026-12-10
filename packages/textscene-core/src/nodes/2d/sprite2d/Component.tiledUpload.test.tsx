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
import { onlySlot } from '../../../r3f/canvasShader/slotProps.testkit';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const HFRAMES = 4;
const SHEET_WIDTH = 4096;

function spriteAt(frame: number) {
  const heading = { type: 'node', attributes: { type: 'Sprite2D', name: 'S' } };
  const properties = parseSprite2D(heading, {
    texture: SHEET_REF,
    hframes: String(HFRAMES),
    frame: String(frame),
  });
  return <Sprite2D node={{ rawProperties: {}, name: 'S', type: 'Sprite2D', children: [], properties }} />;
}

describe('Sprite2D over a sheet that uploads in bands', () => {
  it('draws the sheet while its frame changes every frame', async () => {
    const sprite = await mountSheetSprite(spriteAt);
    for (let frameIndex = 1; frameIndex <= SHEET_BANDS; frameIndex += 1) {
      await sprite.tick();
      await sprite.showFrame(frameIndex % HFRAMES);
    }
    await sprite.tick();

    expect(onlySlot().texture).not.toBeNull();
  });

  it('copies each row of the sheet once across frame changes', async () => {
    const sprite = await mountSheetSprite(spriteAt);
    for (let frameIndex = 1; frameIndex <= SHEET_BANDS * 2; frameIndex += 1) {
      await sprite.tick();
      await sprite.showFrame(frameIndex % HFRAMES);
    }

    expect(sprite.gpu.rowsCopied()).toBe(SHEET_HEIGHT);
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
