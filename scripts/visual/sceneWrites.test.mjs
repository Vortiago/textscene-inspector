import { afterEach, describe, expect, it, vi } from 'vitest';
import { applySceneWrites, prepareSceneWrite } from './sceneWrites.mjs';

const write = { path: 'Level/Spot', property: 'light_projector', text: 'Resource("res://light.png")' };
const evaluate = (run, args) => run(args);
const page = { waitForFunction: evaluate, evaluate, evaluateHandle: evaluate };

function host() {
  const node = { get: vi.fn(async () => null), set: vi.fn() };
  const scene = { getNodeOrNull: vi.fn(() => node), load: vi.fn(async () => ({ texture: 4 })) };
  const variant = vi.fn((text) => Number(text));
  vi.stubGlobal('window', { textscene: { scene, variant } });
  return { node, scene, variant };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('live render boundaries', () => {
  it('can settle the initial frame and each group of edits independently', async () => {
    const { node } = host();
    const rendered = [];
    const settle = async () => {
      rendered.push(node.set.mock.calls.length);
    };
    const frame = { settle: true };
    await applySceneWrites(page, [frame, write, write, frame, write, frame], settle);
    expect(rendered).toEqual([0, 2, 3]);
  });
  it('stops before the next write if the previous frame failed to render', async () => {
    const { node } = host();
    await expect(
      applySceneWrites(page, [{ settle: true }, write], async () => {
        throw new Error('timeout');
      })
    ).rejects.toThrow('timeout');
    expect(node.set).not.toHaveBeenCalled();
  });
});

describe('prepareSceneWrite', () => {
  it('loads the same resource as a reference write without mutating the node', async () => {
    const { node, scene, variant } = host();
    const prepared = await prepareSceneWrite(page, write);
    expect(node.set).not.toHaveBeenCalled();
    expect(prepared.original).toBeNull();
    await applySceneWrites(page, [write]);
    expect(node.set).toHaveBeenCalledWith(write.property, prepared.value);
    expect(scene.load).toHaveBeenCalledWith('res://light.png');
    expect(variant).not.toHaveBeenCalled();
  });

  it('waits for an instanced node and parses Variant text', async () => {
    vi.useFakeTimers();
    const { scene } = host();
    scene.getNodeOrNull.mockReturnValueOnce(null);
    const result = prepareSceneWrite(page, { ...write, property: 'light_energy', text: '2.75' });
    await vi.advanceTimersByTimeAsync(100);
    expect((await result).value).toBe(2.75);
  });

  it('identifies a missing node when its sub-scene never arrives', async () => {
    vi.useFakeTimers();
    host().scene.getNodeOrNull.mockReturnValue(null);
    const checked = expect(prepareSceneWrite(page, write)).rejects.toThrow(write.path);
    await vi.advanceTimersByTimeAsync(10001);
    await checked;
  });
});
