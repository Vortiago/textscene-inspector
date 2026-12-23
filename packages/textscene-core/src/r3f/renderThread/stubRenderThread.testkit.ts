import { vi, type Mocked } from 'vitest';
import { EMPTY_VIEW_STATUS } from '../viewStatus/viewStatus';
import type { RenderThread } from './renderThread';

/** A render thread whose commands are spies, so a test reads the listeners the page registers. */
export function stubRenderThread(): Mocked<RenderThread> {
  return {
    status: {
      status: () => EMPTY_VIEW_STATUS,
      subscribe: () => () => {},
      whenSettled: vi.fn(),
      captureImage: vi.fn(),
    },
    isPictureFinal: vi.fn(() => true),
    showScene: vi.fn(),
    mountStage: vi.fn(),
    update: vi.fn(),
    resize: vi.fn(),
    onSelect: vi.fn(() => () => {}),
    input: vi.fn(),
    onStageRequest: vi.fn(() => () => {}),
    followCameras: vi.fn(),
    onFreelook: vi.fn(() => () => {}),
    showView2D: vi.fn(),
    onDrawnView2D: vi.fn(() => () => {}),
    onViewportSize2D: vi.fn(() => () => {}),
    onSelectionMarker2D: vi.fn(() => () => {}),
    reads2D: {
      rectOf: vi.fn(async () => null),
      cameraViewOf: vi.fn(async () => null),
      selectAt: vi.fn(async () => null),
    },
    showTransport: vi.fn(),
    assertCamera: vi.fn(async () => {}),
    onFailure: vi.fn(),
    dispose: vi.fn(),
  } as unknown as Mocked<RenderThread>;
}
