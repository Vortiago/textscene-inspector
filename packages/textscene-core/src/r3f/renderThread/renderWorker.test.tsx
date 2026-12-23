import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageChannel } from 'node:worker_threads';
import * as logger from '@textscene/utils/logger';
import { createPortChannel, type MessageEndpoint } from './portChannel';
import type { RenderProtocol, StageMount } from './renderThreadMessages';
import type { AnimationFrames } from './pageFramePacing';
import { NO_COUNT } from './portChannel.testkit';
import { error } from '@textscene/utils/logger';
import { serveRenderWorker } from './renderWorker';
import type { EditorCameraBacking, EditorCameras } from '../editorView/editorCamera/editorCameras';
import type { ViewStatusStore } from '../viewStatus/viewStatus';

/** What each served worker makes, the last one's last. */
const made = vi.hoisted(() => ({ stores: [] as ViewStatusStore[], cameras: [] as EditorCameras[] }));

vi.mock('../viewStatus/viewStatus', async (importOriginal) => {
  const original = await importOriginal<typeof import('../viewStatus/viewStatus')>();
  const createViewStatusStore = () => {
    const store = original.createViewStatusStore();
    made.stores.push(store);
    return store;
  };
  return { ...original, createViewStatusStore };
});

vi.mock('../editorView/editorCamera/editorCameras', async (importOriginal) => {
  const original = await importOriginal<typeof import('../editorView/editorCamera/editorCameras')>();
  const createEditorCameras = () => {
    const cameras = original.createEditorCameras();
    made.cameras.push(cameras);
    return cameras;
  };
  return { ...original, createEditorCameras };
});

const opened: { close(): void }[] = [];
afterEach(() => {
  opened.splice(0).forEach((closable) => closable.close());
  logger.setLogAdapter(null);
  logger.setLogFilter(null);
});

/** The page's end of a channel to a served worker, and the worker's scope, which `scope` adds frames to. */
function servedWorkerWith(scope: Partial<AnimationFrames>) {
  const { port1, port2 } = new MessageChannel();
  const worker = Object.assign(port2, scope) as unknown as MessageEndpoint & Partial<AnimationFrames>;
  serveRenderWorker(worker);
  const page = createPortChannel<RenderProtocol['page'], RenderProtocol['worker']>(
    port1 as unknown as MessagePort,
    NO_COUNT
  );
  opened.push(page, port1, port2);
  return { page, worker };
}

const servedWorker = () => servedWorkerWith({}).page;

const SIZE = { width: 64, height: 64, devicePixelRatio: 1 };

const STAGE: StageMount = {
  view: 1,
  canvas: {} as OffscreenCanvas,
  mode: '3D',
  options: { hasOnSelect: false },
  size: SIZE,
};

/** A page whose worker has mounted a stage, and the spy on the changes its view hears of. */
async function mountedStage() {
  const page = servedWorker();
  const mounts = new Promise((resolve) => page.on('failure', resolve));
  page.send('mount', STAGE);
  await mounts;
  const viewChanged = vi.spyOn(made.stores.at(-1)!, 'viewChanged');
  return { page, viewChanged };
}

/** A 3D stage's camera, and `move`, which tells its observers of a new pose as a pointer drag does. */
function editorCamera() {
  const observers = new Set<() => void>();
  const backing: EditorCameraBacking = {
    get: () => null,
    set: () => true,
    call: () => null,
    pose: () => null,
    setPose: () => {},
    scene: () => 'res://main.tscn',
    observe(listener) {
      observers.add(listener);
      return () => void observers.delete(listener);
    },
  };
  return { backing, move: () => observers.forEach((observer) => observer()) };
}

describe('serveRenderWorker', () => {
  it('sends the page each line its logger logs', async () => {
    const page = servedWorker();
    const logged = new Promise((resolve) => page.on('log', resolve));

    logger.warn('[material] a line');

    await expect(logged).resolves.toEqual({
      level: 'warn',
      message: '[material] a line',
      details: [],
      key: expect.any(String),
    });
  });

  it('sends the page each line, whatever log filter the worker set before', async () => {
    logger.setLogFilter(() => false);
    const page = servedWorker();
    const logged = new Promise((resolve) => page.on('log', resolve));

    logger.warn('[material] a line');

    await expect(logged).resolves.toMatchObject({ message: '[material] a line' });
  });

  it('rejects a capture while no stage is mounted, naming what it expected', async () => {
    const page = servedWorker();

    await expect(page.request('capture', [])).rejects.toThrow('expected a mounted stage, got none');
  });

  it('rejects a 2D read while no stage is mounted', async () => {
    const page = servedWorker();

    await expect(page.request('rectOf2D', ['Root'])).rejects.toThrow('expected a mounted stage, got none');
  });

  it('checks a camera against the scene it opened, which loads its own instances', async () => {
    const page = servedWorker();
    page.serve('loadResource', async () => null);
    const reach = { canStamp: false, canListFiles: false, canListDirectory: false, canWatch: false };
    page.send('scene', {
      rootScenePath: 'res://main.tscn',
      reach: { ...reach, resolvesDeclaredPaths: false },
    });
    const source =
      '[gd_scene format=3]\n[node name="Main" type="Node3D"]\n[node name="Cam" type="Camera3D" parent="."]\n';
    page.send('command', { kind: 'source', source });

    await expect(page.request('assertCamera', ['Cam'])).resolves.toBeUndefined();
    await expect(page.request('assertCamera', ['Gone'])).rejects.toThrow('got no node once the scene loaded');
  });

  it('opens each scene the page switches to', async () => {
    const page = servedWorker();
    page.serve('loadResource', async () => null);
    const reach = { canStamp: false, canListFiles: false, canListDirectory: false, canWatch: true };
    const open = (rootScenePath: string) =>
      page.send('scene', { rootScenePath, reach: { ...reach, resolvesDeclaredPaths: false } });
    open('res://first.tscn');
    open('res://second.tscn');
    const source =
      '[gd_scene format=3]\n[node name="Main" type="Node3D"]\n[node name="Cam" type="Camera3D" parent="."]\n';
    page.send('command', { kind: 'source', source });

    await expect(page.request('assertCamera', ['Cam'])).resolves.toBeUndefined();
  });

  it('reports a stage whose canvas has no WebGL2 context, so the page draws the view itself', async () => {
    const page = servedWorker();
    const failure = new Promise<string>((resolve) => page.on('failure', resolve));

    page.send('mount', STAGE);

    expect(await failure).toEqual(expect.any(String));
  });

  it('starts the convergence of its view over once it has applied a change of the page', async () => {
    const { page, viewChanged } = await mountedStage();

    page.send('resize', { ...SIZE, width: 128 });

    await vi.waitFor(() => expect(viewChanged).toHaveBeenCalledOnce());
  });

  it('starts it over when a pointer moves the editor camera, which the page does not count', async () => {
    const { viewChanged } = await mountedStage();
    const { backing, move } = editorCamera();
    made.cameras.at(-1)!.slot('Camera3D').bind(backing);
    viewChanged.mockClear();

    move();

    expect(viewChanged).toHaveBeenCalledOnce();
  });

  it('keeps it for a message that changes no picture, such as a check of a camera (edge case)', async () => {
    const { page, viewChanged } = await mountedStage();

    await expect(page.request('assertCamera', ['Cam'])).rejects.toThrow('expected an opened scene');

    expect(viewChanged).not.toHaveBeenCalled();
  });

  it('asks the page for a frame, and draws its own once the page has drawn', async () => {
    const ownFrame = vi.fn(() => 1);
    const scope = { requestAnimationFrame: ownFrame, cancelAnimationFrame: vi.fn() };
    const { page, worker } = servedWorkerWith(scope);
    const asked = new Promise<void>((resolve) => page.on('askFrame', () => resolve()));
    const frame = vi.fn();

    worker.requestAnimationFrame!(frame);
    await asked;
    expect(ownFrame).not.toHaveBeenCalled();
    page.send('pageFrame', null);

    await vi.waitFor(() => expect(ownFrame).toHaveBeenCalledOnce());
  });

  it('sends the page each line its drawing logs', async () => {
    const page = servedWorker();
    const line = new Promise((resolve) => page.on('log', resolve));

    error('[material] two declarations');

    expect(await line).toMatchObject({ level: 'error', message: '[material] two declarations', details: [] });
  });

  it('leaves a scope without frames unpaced', async () => {
    const { worker } = servedWorkerWith({});

    expect(worker.requestAnimationFrame).toBeUndefined();
  });
});
