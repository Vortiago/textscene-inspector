import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageChannel } from 'node:worker_threads';
import * as logger from '@textscene/utils/logger';
import { createPortChannel, type MessageEndpoint } from './portChannel';
import type { RenderProtocol } from './renderThreadMessages';
import type { AnimationFrames } from './pageFramePacing';
import { NO_COUNT } from './portChannel.testkit';
import { error } from '@textscene/utils/logger';
import { serveRenderWorker } from './renderWorker';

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

    page.send('mount', {
      view: 1,
      canvas: {} as OffscreenCanvas,
      mode: '3D',
      options: { hasOnSelect: false },
      size: { width: 64, height: 64, devicePixelRatio: 1 },
    });

    expect(await failure).toEqual(expect.any(String));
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
