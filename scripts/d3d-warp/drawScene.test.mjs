import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createCaptureContext, openScene } from '../visual/previewServer.mjs';
import { drawScene } from './drawScene.mjs';

vi.mock('../visual/previewServer.mjs', () => ({
  createCaptureContext: vi.fn(),
  openScene: vi.fn(),
  sceneStillLoading: () => null,
}));

beforeEach(() => {
  vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  createCaptureContext.mockImplementation(() => ({
    newPage: () => Object.assign(new EventEmitter(), { waitForTimeout: vi.fn() }),
    close: vi.fn(),
  }));
});
afterEach(() => vi.restoreAllMocks());

const draw = (name) => drawScene({}, 'http://localhost', { name, file: name + '.tscn' });

it('preserves both first failures and raw logs when navigation throws', async () => {
  const write = process.stderr.write;
  const timeout = new Error('navigation timeout');
  const exit = 'pw:browser [pid=123][err] GPU process exited unexpectedly: exit_code=-1073741819';
  openScene.mockImplementationOnce((page) => {
    process.stderr.write(exit.slice(0, 25));
    process.stderr.write(exit.slice(25) + '\npw:browser GPU process crashed\n');
    page.emit('console', { type: () => 'warning', text: () => 'WebGL: CONTEXT_LOST_WEBGL' });
    page.emit('pageerror', new Error('second'));
    throw timeout;
  });
  const { faults } = await draw('garden');
  expect(process.stderr.write).toBe(write);
  expect(write.mock.calls.map(([chunk]) => chunk).join('')).toBe(exit + '\npw:browser GPU process crashed\n');
  expect(console.log).toHaveBeenCalledWith('[d3d]   garden pageerror: Error: second');
  expect(faults).toEqual([
    'first native: ' + exit,
    'first page: warning: WebGL: CONTEXT_LOST_WEBGL',
    'not drawn: Error: navigation timeout',
  ]);
  expect(console.error).toHaveBeenCalledWith('[d3d] garden', timeout);
  expect(console.error).toHaveBeenCalledWith('[d3d] garden: ' + faults.join(' | '));
});

it('keeps an isolated timeout free of the previous scene’s GPU failure', async () => {
  openScene
    .mockImplementationOnce(() => {
      process.stderr.write('pw:browser GPU process exited unexpectedly\n');
      return { target: {} };
    })
    .mockRejectedValueOnce(new Error('timeout'));
  expect((await draw('first')).faults).toHaveLength(1);
  expect((await draw('second')).faults).toEqual(['not drawn: Error: timeout']);
});

it('accepts a clean draw with unrelated Chrome stderr', async () => {
  openScene.mockImplementationOnce(() => {
    process.stderr.write('pw:browser [err] ERROR: registration failed\n');
    return { target: {} };
  });
  expect((await draw('clean')).faults).toEqual([]);
  expect(console.error).not.toHaveBeenCalled();
});

it('keeps the page failure first if it arrives before the native crash', async () => {
  openScene.mockImplementationOnce((page) => {
    page.emit('pageerror', new Error('draw failed'));
    process.stderr.write('pw:browser GPU process crashed\n');
    return { target: {} };
  });
  expect((await draw('reversed')).faults).toEqual([
    'first page: pageerror: Error: draw failed',
    'first native: pw:browser GPU process crashed',
  ]);
});

it('fails a draw that logs no line its scene expects', async () => {
  openScene.mockImplementationOnce(() => ({ target: {} }));
  const scene = { name: 'fitted', file: 'fitted.tscn', expectedLog: /texture units this device has/ };

  expect((await drawScene({}, 'http://localhost', scene)).faults).toEqual([
    'not drawn as expected: no console line matched /texture units this device has/',
  ]);
});

it('accepts a draw that logs the line its scene expects', async () => {
  openScene.mockImplementationOnce((page) => {
    page.emit('console', { type: () => 'warning', text: () => 'the 16 texture units this device has.' });
    return { target: {} };
  });
  const scene = { name: 'fitted', file: 'fitted.tscn', expectedLog: /texture units this device has/ };

  expect((await drawScene({}, 'http://localhost', scene)).faults).toEqual([]);
});
