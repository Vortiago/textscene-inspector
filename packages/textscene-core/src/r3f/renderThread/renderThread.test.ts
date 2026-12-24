import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRenderThread } from './renderThread';
import { lineKey } from './logRelay';
import { fakeRenderWorker } from './renderThread.testkit';
import { pageEnvironment } from '../../utils/pageEnvironment';
import { warningsOf } from '../testing/logWarnings';
import { EMPTY_VIEW_STATUS, type ViewSettled } from '../viewStatus/viewStatus';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createRenderThread', () => {
  it("logs a line the worker logged with the page's logger", async () => {
    // Fresh modules, as the page counts the worker's lines for its life.
    vi.resetModules();
    const logger = await import('@textscene/utils/logger');
    const { createRenderThread } = await import('./renderThread');
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const worker = fakeRenderWorker();
    createRenderThread(worker);

    worker.emit({
      kind: 'event',
      name: 'log',
      payload: {
        level: 'warn',
        message: '[material] a line',
        details: [],
        key: lineKey('warn', '[material] a line', []),
      },
    });

    expect(warn).toHaveBeenCalledWith('[material] a line');
  });

  it('sends the worker the page’s environment before anything else', () => {
    const worker = fakeRenderWorker();

    createRenderThread(worker);

    expect(worker.posted[0]).toEqual({
      kind: 'event',
      name: 'environment',
      payload: { ...pageEnvironment(), timeOrigin: performance.timeOrigin },
    });
  });

  it('asks the worker’s 2D world where a node stands, by its live path', () => {
    const worker = fakeRenderWorker();
    const thread = createRenderThread(worker);

    void thread.reads2D.rectOf('Main/Sprite');

    expect(worker.posted.at(-1)).toMatchObject({
      kind: 'request',
      method: 'rectOf2D',
      args: ['Main/Sprite'],
    });
  });

  it('asks the worker whether its scene has a Camera3D at a path', () => {
    const worker = fakeRenderWorker();
    const thread = createRenderThread(worker);

    void thread.assertCamera('Hud/Camera');

    expect(worker.posted.at(-1)).toMatchObject({
      kind: 'request',
      method: 'assertCamera',
      args: ['Hud/Camera'],
    });
  });

  it('sends the worker each view the page’s 2D chrome moves to', () => {
    const worker = fakeRenderWorker();
    const thread = createRenderThread(worker);

    thread.showView2D({ pan: { x: 3, y: 4 }, zoom: 2 });

    expect(worker.posted.at(-1)).toEqual({
      kind: 'event',
      name: 'view2D',
      payload: { pan: { x: 3, y: 4 }, zoom: 2 },
    });
  });

  it('logs each line the worker sends on the page', () => {
    const worker = fakeRenderWorker();
    createRenderThread(worker);

    const line = { level: 'warn', message: '[material] two declarations', details: [], key: 'two' };
    const warnings = warningsOf(() => worker.emit({ kind: 'event', name: 'log', payload: line }));

    expect(warnings).toEqual(['[material] two declarations']);
  });

  it('tells the page’s 2D chrome each view the worker has drawn', () => {
    const worker = fakeRenderWorker();
    const thread = createRenderThread(worker);
    const drawn: unknown[] = [];
    thread.onDrawnView2D((view) => drawn.push(view));

    worker.emit({ kind: 'event', name: 'drawnView2D', payload: { pan: { x: 3, y: 4 }, zoom: 2 } });

    expect(drawn).toEqual([{ pan: { x: 3, y: 4 }, zoom: 2 }]);
  });

  it('hands the page the view when the worker reports a failure, such as no WebGL2 context', () => {
    const worker = fakeRenderWorker();
    const thread = createRenderThread(worker);
    const reasons: string[] = [];
    thread.onFailure((reason) => reasons.push(reason));

    worker.emit({ kind: 'event', name: 'failure', payload: 'Error creating WebGL context.' });

    expect(reasons).toEqual(['the render worker failed: Error creating WebGL context.']);
  });

  it('hands the page the view when the canvas cannot transfer', () => {
    const thread = createRenderThread(fakeRenderWorker());
    const reasons: string[] = [];
    thread.onFailure((reason) => reasons.push(reason));
    const canvas = {
      transferControlToOffscreen: () => {
        throw new Error('the canvas has a context');
      },
    } as unknown as HTMLCanvasElement;

    thread.mountStage(canvas, '3D', { hasOnSelect: false }, { width: 1, height: 1, devicePixelRatio: 1 });

    expect(reasons).toEqual(['the page could not transfer the canvas: Error: the canvas has a context']);
  });

  describe('a resize of the stage', () => {
    const SIZE = { width: 300, height: 200, devicePixelRatio: 2 };
    const transferable = { transferControlToOffscreen: () => ({}) } as unknown as HTMLCanvasElement;
    const resizes = (posted: unknown[]) =>
      posted.filter((message) => (message as { name?: string }).name === 'resize');

    function mounted() {
      const worker = fakeRenderWorker();
      const thread = createRenderThread(worker);
      thread.mountStage(transferable, '3D', { hasOnSelect: false }, SIZE);
      return { worker, thread };
    }

    it('sends nothing for the size the mount sent', () => {
      const { worker, thread } = mounted();
      thread.resize({ ...SIZE });
      expect(resizes(worker.posted)).toEqual([]);
    });

    it('sends each new width, height or pixel ratio', () => {
      const { worker, thread } = mounted();
      thread.resize({ ...SIZE, width: 301 });
      thread.resize({ ...SIZE, width: 301, height: 201 });
      thread.resize({ ...SIZE, width: 301, height: 201, devicePixelRatio: 1 });
      expect(resizes(worker.posted)).toHaveLength(3);
    });

    it('sends nothing for a repeat of the last size it sent', () => {
      const { worker, thread } = mounted();
      thread.resize({ ...SIZE, width: 301 });
      thread.resize({ ...SIZE, width: 301 });
      expect(resizes(worker.posted)).toHaveLength(1);
    });
  });

  describe('a change to what the view draws', () => {
    const settledAt = (commands: number) => ({
      kind: 'event',
      name: 'status',
      payload: { view: 0, commands, status: { ...EMPTY_VIEW_STATUS, settled: {} as ViewSettled } },
    });

    it('leaves the view unsettled until the worker reports it drew the change', () => {
      const worker = fakeRenderWorker();
      const thread = createRenderThread(worker);
      worker.emit(settledAt(0));

      thread.update({ hasOnSelect: false, selected: 'Main/Box' });
      worker.emit(settledAt(0));
      expect(thread.status.status().settled).toBeNull();

      worker.emit(settledAt(1));
      expect(thread.status.status().settled).not.toBeNull();
    });
  });
});
