import { vi } from 'vitest';
import {
  CANVAS_TEXTURE_REF,
  describeCanvasTextureItem,
  renderOnLitCanvas,
} from '../testing/canvasTextureLighting';
import type { TscnInternalResource } from '../../parser/types';
import { TestDrawer } from './testDrawer.testkit';

vi.mock('../canvasShader/CanvasShaderSlot', async () =>
  (await import('../canvasShader/slotProps.testkit')).recordingSlotModule()
);

function render(wrapper: TscnInternalResource) {
  return renderOnLitCanvas(<TestDrawer texture={CANVAS_TEXTURE_REF} />, [wrapper]);
}

// canvas.glsl:652-665, texture_storage.cpp:737
describeCanvasTextureItem('CanvasMeshBody', render);
