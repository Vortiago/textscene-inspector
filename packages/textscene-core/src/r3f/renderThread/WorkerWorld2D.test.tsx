import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { createWorld2D, WorkerWorld2D, type World2DProtocol } from './WorkerWorld2D';
import { UNFITTED_VIEW, type StageView } from '../world2D/stageView';
import type { WorkerChannel } from './portChannel';

const frames: (() => void)[] = [];

vi.mock('@react-three/fiber', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@react-three/fiber')>()),
  useFrame: (callback: () => void) => void frames.push(callback),
}));
vi.mock('../hooks/useRootScene', () => ({
  useRootScene: () => ({ rootScene: undefined, nodes: null, materialRanks: null }),
}));
vi.mock('../contexts/ProjectSettingsContext', () => ({
  useProjectSettings: () => ({ viewportSize: { width: 320, height: 180 } }),
}));
vi.mock('../world2D/World2DContents', () => ({ World2DContents: () => null }));
vi.mock('../editorView/Canvas2DStage/FocusSelection2D', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../editorView/Canvas2DStage/FocusSelection2D')>()),
  FocusSelection2D: () => null,
}));
vi.mock('../firstLoad/FirstLoadHold', () => ({ FirstLoadHold: () => null }));
vi.mock('../viewStatus/CanvasViewReport', () => ({ CanvasViewReport: () => null }));

const MOVED_VIEW: StageView = { pan: { x: 4, y: 8 }, zoom: 2 };

function mount() {
  frames.length = 0;
  const send = vi.fn();
  const world = createWorld2D();
  render(<WorkerWorld2D world={world} channel={{ send } as unknown as WorkerChannel<World2DProtocol>} />);
  const drawFrame = () => frames.forEach((frame) => frame());
  return { send, world, drawFrame };
}

describe('createWorld2D', () => {
  it('starts every world at the unfitted view', () => {
    expect(createWorld2D().view.get()).toBe(UNFITTED_VIEW);
  });

  it('gives each world a stage and a camera of its own', () => {
    const [first, second] = [createWorld2D(), createWorld2D()];

    expect(first.camera).not.toBe(second.camera);
    expect(first.stage2D).not.toBe(second.stage2D);
  });
});

describe('WorkerWorld2D', () => {
  it("sends the page the project's viewport size", () => {
    const { send } = mount();

    expect(send).toHaveBeenCalledWith('viewportSize2D', { width: 320, height: 180 });
  });

  it('reports the view a frame draws, once while it stays the same', () => {
    const { send, drawFrame } = mount();

    drawFrame();
    drawFrame();

    expect(send.mock.calls.filter(([name]) => name === 'drawnView2D')).toEqual([
      ['drawnView2D', UNFITTED_VIEW],
    ]);
  });

  it('reports a view the page moved, in the next frame', () => {
    const { send, world, drawFrame } = mount();
    drawFrame();

    world.view.set(MOVED_VIEW);
    drawFrame();

    expect(send).toHaveBeenLastCalledWith('drawnView2D', MOVED_VIEW);
  });
});
