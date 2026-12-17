import { describe, expect, it, vi } from 'vitest';
import {
  createEditorCameras,
  type EditorCameraBacking,
  type EditorCameraSlot,
} from '../editorView/editorCamera/editorCameras.js';
import { variant } from '../../scene/variant.js';
import { channelPair } from './portChannel.testkit';
import type { EditorCameraProtocol } from './editorCameraRelay';
import { pageMessageCounter, workerMessageCounter } from './messageCounter';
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
  const poseSet = vi.fn();
  const poseSent = vi.fn();
  const { page, worker } = channelPair<EditorCameraProtocol>({
    page: pageMessageCounter({ commandSent: poseSent, viewChangeSent: poseSent }),
    worker: workerMessageCounter(poseSet),
  });
  const workerCameras = relayEditorCameras(worker, createEditorCameras());
  const pageCameras = createEditorCameras();
  const stopFollowing = followWorkerCameras(page, pageCameras);
  return { page, workerCameras, pageCameras, poseSet, poseSent, stopFollowing };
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

  it('leaves the page’s camera out of the tree once the page stops following', async () => {
    const { workerCameras, pageCameras, stopFollowing } = relayed();
    workerCameras.slot('Camera3D').bind(stageCamera().backing);
    const node = pageCameras.slot('Camera3D').node;
    await node.treeEntered();

    stopFollowing();

    expect(node.isInsideTree()).toBe(false);
  });

  it('binds the cameras of a second follow once the first stops', async () => {
    const { page, workerCameras, stopFollowing } = relayed();
    stopFollowing();
    const nextCameras = createEditorCameras();
    followWorkerCameras(page, nextCameras);

    workerCameras.slot('Camera3D').bind(stageCamera().backing);

    await expect(nextCameras.slot('Camera3D').node.treeEntered()).resolves.toBeUndefined();
  });

  it.each(['cameraGet', 'cameraSet', 'cameraCall'] as const)(
    'refuses a %s that arrives once no stage binds the camera, so the view does not wait for it',
    async (method) => {
      const { page } = relayed();

      await expect(page.request(method, ['Camera3D', 'fov', []])).rejects.toThrow(/Camera3D/);
    }
  );

  it('counts a pose the page sets on both sides, as a change the worker draws', async () => {
    const { workerCameras, pageCameras, poseSet, poseSent } = relayed();
    const first = workerCameras.slot('Camera3D').bind(stageCamera().backing);
    await pageCameras.slot('Camera3D').node.treeEntered();
    first();
    await vi.waitFor(() => expect(pageCameras.slot('Camera3D').node.isInsideTree()).toBe(false));

    const { backing } = stageCamera();
    workerCameras.slot('Camera3D').bind(backing);

    await vi.waitFor(() => expect(poseSet).toHaveBeenCalledTimes(1));
    expect(poseSent).toHaveBeenCalledTimes(1);
  });

  const ASKS: [string, (node: EditorCameraSlot['node']) => Promise<unknown>][] = [
    ['read', (node) => node.get('transform')],
    ['write', (node) => node.set('fov', 60)],
    ['call', (node) => node.call('focus')],
  ];

  it.each(ASKS)('counts a %s on the page before the worker serves it', async (_, ask) => {
    const { workerCameras, pageCameras, poseSet, poseSent } = relayed();
    workerCameras.slot('Camera3D').bind(stageCamera().backing);
    const node = pageCameras.slot('Camera3D').node;
    await node.treeEntered();
    const order: string[] = [];
    poseSent.mockImplementation(() => order.push('sent'));
    poseSet.mockImplementation(() => order.push('served'));

    await ask(node);

    expect(order).toEqual(['sent', 'served']);
  });

  it.each(ASKS)('counts a %s on the worker once it has served it', async (_, ask) => {
    const { workerCameras, pageCameras, poseSet } = relayed();
    workerCameras.slot('Camera3D').bind(stageCamera().backing);
    const node = pageCameras.slot('Camera3D').node;
    await node.treeEntered();
    poseSet.mockClear();

    await ask(node);

    expect(poseSet).toHaveBeenCalledTimes(1);
  });
});
