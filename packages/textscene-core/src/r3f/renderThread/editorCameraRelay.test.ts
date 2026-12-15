import { describe, expect, it, vi } from 'vitest';
import { createEditorCameras, type EditorCameraBacking } from '../editorView/editorCamera/editorCameras.js';
import { variant } from '../../scene/variant.js';
import { channelPair } from './portChannel.testkit';
import { followWorkerCameras, relayEditorCameras } from './editorCameraRelay.js';

/** A stage's camera: a fov it keeps, and a pose `move` changes. */
function stageCamera(scene = 'res://main.tscn') {
  let fov = 75;
  let pose: unknown = { distance: 4 };
  const observers = new Set<() => void>();
  const backing: EditorCameraBacking = {
    get: (property) =>
      property === 'fov' ? fov : property === 'transform' ? variant('Vector3(1, 2, 3)') : null,
    set(property, value) {
      if (property !== 'fov' || typeof value !== 'number') return false;
      fov = value;
      return true;
    },
    call: vi.fn(() => null),
    pose: () => pose,
    setPose: vi.fn((next: unknown) => (pose = next)),
    scene: () => scene,
    observe(listener) {
      observers.add(listener);
      return () => observers.delete(listener);
    },
  };
  const move = (next: unknown) => {
    pose = next;
    observers.forEach((observer) => observer());
  };
  return { backing, move };
}

function relayed() {
  const { page, worker } = channelPair();
  const workerCameras = relayEditorCameras(worker, createEditorCameras());
  const pageCameras = createEditorCameras();
  followWorkerCameras(page, pageCameras);
  return { workerCameras, pageCameras };
}

describe('the editor camera relay', () => {
  it('answers the page’s read from the camera the worker’s stage binds', async () => {
    const { workerCameras, pageCameras } = relayed();
    workerCameras.slot('Camera3D').bind(stageCamera().backing);

    const node = pageCameras.slot('Camera3D').node;

    expect(await node.get('fov')).toBe(75);
    expect(await node.get('transform')).toMatchObject({ text: 'Vector3(1, 2, 3)' });
  });

  it('writes the page’s value to the worker’s camera and answers whether it took it', async () => {
    const { workerCameras, pageCameras } = relayed();
    workerCameras.slot('Camera3D').bind(stageCamera().backing);
    const node = pageCameras.slot('Camera3D').node;

    expect(await node.set('fov', 60)).toBe(true);
    expect(await node.set('near', 2)).toBe(false);
    expect(await node.get('fov')).toBe(60);
  });

  it('calls the worker’s camera with the page’s arguments', async () => {
    const { workerCameras, pageCameras } = relayed();
    const { backing } = stageCamera();
    workerCameras.slot('Camera3D').bind(backing);

    await pageCameras.slot('Camera3D').node.call('focus', '/root/Main/Box');

    expect(backing.call).toHaveBeenCalledWith('focus', ['/root/Main/Box']);
  });

  it('tells the page’s observers of each pose the worker’s camera moves to', async () => {
    const { workerCameras, pageCameras } = relayed();
    const { backing, move } = stageCamera();
    workerCameras.slot('Camera2D').bind(backing);
    const node = pageCameras.slot('Camera2D').node;
    await node.treeEntered();
    const observer = vi.fn();
    node.observe(observer);

    move({ zoom: 2 });

    await vi.waitFor(() => expect(observer).toHaveBeenCalled());
  });

  it('leaves the page’s camera out of the tree once the worker’s stage unbinds it', async () => {
    const { workerCameras, pageCameras } = relayed();
    const unbind = workerCameras.slot('Camera3D').bind(stageCamera().backing);
    const node = pageCameras.slot('Camera3D').node;
    await node.treeEntered();

    unbind();

    await vi.waitFor(() => expect(node.isInsideTree()).toBe(false));
  });
});
