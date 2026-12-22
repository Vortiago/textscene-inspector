import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { setLogAdapter, type LogAdapter, type LogLevel } from '@textscene/utils/logger';
import { withParseWarnings } from '../../parser/parseWarnings';
import { channelPair } from './portChannel.testkit';
import { printWorkerLog, sendLogToPage, type LogProtocol } from './logRelay';

const LEVELS = ['trace', 'debug', 'info', 'warn', 'error'] as const satisfies readonly LogLevel[];

afterEach(() => setLogAdapter(null));

/** The adapter a host installs on its page. */
function hostAdapter() {
  const adapter = { trace: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  setLogAdapter(adapter satisfies LogAdapter);
  return adapter;
}

describe('sendLogToPage', () => {
  it.each(LEVELS)('sends a line the worker logs at %s to the page', async (level) => {
    const { page, worker } = channelPair<LogProtocol>();
    const received = new Promise((resolve) => page.on('log', resolve));
    sendLogToPage(worker);

    logger[level]('[Shadow] no atlas');

    expect(await received).toEqual({ level, message: '[Shadow] no atlas', args: [] });
  });

  it('sends a caught value as its text, a value no message can clone included (edge case)', async () => {
    const { page, worker } = channelPair<LogProtocol>();
    const received = new Promise((resolve) => page.on('log', resolve));
    sendLogToPage(worker);

    logger.warn('[Sky] no environment', new Error('lost'), Symbol('context'));

    expect(await received).toMatchObject({ args: ['Error: lost', 'Symbol(context)'] });
  });

  it('sends the warnings of a parse with their source, so the page knows the text (edge case)', async () => {
    const { page, worker } = channelPair<LogProtocol>();
    const received = new Promise((resolve) => page.on('parseWarnings', resolve));
    const stop = sendLogToPage(worker);

    withParseWarnings('res://main.tscn', () => logger.warn('[Parser] no root', new Error('lost')));

    expect(await received).toEqual({
      source: 'res://main.tscn',
      warnings: [['[Parser] no root', 'Error: lost']],
    });
    stop();
  });

  it('sends nothing once stopped', () => {
    const { worker } = channelPair<LogProtocol>();
    const send = vi.spyOn(worker, 'send');

    sendLogToPage(worker)();
    logger.warn('[Shadow] no atlas');

    expect(send).not.toHaveBeenCalled();
  });
});

describe('printWorkerLog', () => {
  it('prints a parse warning once where the page and the worker each parse the file', async () => {
    const { page, worker } = channelPair<LogProtocol>();
    const adapter = hostAdapter();
    printWorkerLog(page);

    withParseWarnings('res://both.tscn', () => logger.warn('[Parser] no root'));
    worker.send('parseWarnings', { source: 'res://both.tscn', warnings: [['[Parser] no root']] });
    worker.send('log', { level: 'info', message: 'loaded', args: [] });

    await vi.waitFor(() => expect(adapter.info).toHaveBeenCalled());
    expect(adapter.warn).toHaveBeenCalledExactlyOnceWith('[Parser] no root');
  });

  it.each(LEVELS)("prints a line of the worker through the page's log adapter at %s", async (level) => {
    const { page, worker } = channelPair<LogProtocol>();
    const adapter = hostAdapter();
    printWorkerLog(page);

    worker.send('log', { level, message: '[Sky] no environment', args: ['Error: lost'] });

    await vi.waitFor(() =>
      expect(adapter[level]).toHaveBeenCalledExactlyOnceWith('[Sky] no environment', 'Error: lost')
    );
  });
});
