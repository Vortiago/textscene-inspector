import { describe, expect, it, vi } from 'vitest';
import { openScene } from '../../scene/openScene';
import '../sceneLiveTree';
import { EMPTY_VIEW_STATUS, type ViewSettled, type ViewStatusSource } from './viewStatus';
import { viewAnswers } from './viewAnswers';

const scene = openScene({
  source: '[gd_scene format=3]\n\n[node name="Main" type="Node3D"]\n',
  provider: { loadResource: async () => null },
});
const SETTLED = { frame: 1 } as unknown as ViewSettled;

function settledStore(): ViewStatusSource {
  return {
    status: () => EMPTY_VIEW_STATUS,
    subscribe: () => () => {},
    whenSettled: async () => SETTLED,
    captureImage: vi.fn(),
  };
}

function answersLookingThrough(camera: string, assertCamera: (path: string) => Promise<void>) {
  return viewAnswers({
    scene: () => scene,
    store: settledStore(),
    ending: new AbortController().signal,
    lookedThrough: () => camera,
    assertCamera,
  });
}

describe('viewAnswers', () => {
  it('settles once the view that draws the scene finds the camera', async () => {
    const assertCamera = vi.fn(async () => {});

    await expect(answersLookingThrough('Hud/Camera', assertCamera).settled).resolves.toBe(SETTLED);
    expect(assertCamera).toHaveBeenCalledWith('Hud/Camera');
  });

  it('rejects with the reason the view that draws the scene finds no camera', async () => {
    const refused = async () => {
      throw new Error('expected a Camera3D at "Gone", got no node once the scene loaded');
    };

    await expect(answersLookingThrough('Gone', refused).settled).rejects.toThrow('got no node');
  });
});
