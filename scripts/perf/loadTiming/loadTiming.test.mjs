import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { recordLoadTimingWhenOn, recordPageLoadTimingWhenOn } from './loadTiming.mjs';
import { LOAD_TIMING_PREFIX } from './pageRecorder.mjs';

const ON = { TEXTSCENE_LOAD_TIMING: '1' };

function fakeContext() {
  const context = new EventEmitter();
  context.addInitScript = vi.fn(async () => {});
  return context;
}

function logFrom(page, event) {
  page.emit('console', { text: () => LOAD_TIMING_PREFIX + JSON.stringify(event) });
}

describe('recordLoadTimingWhenOn', () => {
  it('installs nothing unless the switch is 1', async () => {
    const context = fakeContext();
    await recordLoadTimingWhenOn(context, {}, () => {});
    await recordLoadTimingWhenOn(context, { TEXTSCENE_LOAD_TIMING: '0' }, () => {});
    expect(context.addInitScript).not.toHaveBeenCalled();
  });

  it('prints each recorded event and skips the app log lines', async () => {
    const context = fakeContext();
    const lines = [];
    await recordLoadTimingWhenOn(context, ON, (line) => lines.push(line));
    expect(context.addInitScript).toHaveBeenCalledOnce();
    const page = new EventEmitter();
    context.emit('page', page);
    logFrom(page, { at: 20, kind: 'navigate', label: '?fixture=lit.tscn' });
    page.emit('console', { text: () => 'an app log line' });
    expect(lines).toEqual(['[load-timing] 20 ms navigate ?fixture=lit.tscn']);
  });

  it('reports unreadable lines even when only a subscriber records the draws', async () => {
    const context = fakeContext();
    const lines = [];
    const events = [];
    await recordLoadTimingWhenOn(
      context,
      {},
      (line) => lines.push(line),
      (event) => events.push(event)
    );
    const page = new EventEmitter();
    context.emit('page', page);
    page.emit('console', { text: () => LOAD_TIMING_PREFIX + '{cut' });
    logFrom(page, { kind: 'firstdraw', at: 41 });
    const draw = { kind: 'first-draw', at: 42, worker: true, ms: 3, shaderLengths: [17] };
    logFrom(page, draw);
    page.emit('close');
    expect(events).toEqual([draw]);
    expect(lines).toEqual([expect.stringContaining('unread line'), expect.stringContaining('firstdraw')]);
  });

  it('still prints a measured event when the subscriber throws', async () => {
    const context = fakeContext();
    const lines = [];
    await recordLoadTimingWhenOn(
      context,
      ON,
      (line) => lines.push(line),
      () => {
        throw new Error('subscriber failure');
      }
    );
    const page = new EventEmitter();
    context.emit('page', page);
    logFrom(page, { kind: 'load', at: 27 });
    expect(lines).toContain('[load-timing] 27 ms load');
    expect(lines.some((line) => line.includes('subscriber failure'))).toBe(true);
  });

  it('prints a line it cannot read with the reason, and keeps listening', async () => {
    const context = fakeContext();
    const lines = [];
    await recordLoadTimingWhenOn(context, ON, (line) => lines.push(line));
    const page = new EventEmitter();
    context.emit('page', page);
    page.emit('console', { text: () => `${LOAD_TIMING_PREFIX}{cut` });
    logFrom(page, { at: 20, kind: 'navigate', label: '?fixture=lit.tscn' });
    expect(lines[0]).toMatch(/^\[load-timing\] unread line ".*\{cut": /);
    expect(lines[1]).toBe('[load-timing] 20 ms navigate ?fixture=lit.tscn');
  });

  it('prints the summary when the page closes', async () => {
    const context = fakeContext();
    const lines = [];
    await recordLoadTimingWhenOn(context, ON, (line) => lines.push(line));
    const page = new EventEmitter();
    context.emit('page', page);
    logFrom(page, { at: 20, kind: 'navigate', label: '?fixture=lit.tscn' });
    page.emit('close');
    expect(lines.at(-1)).toMatch(/^\[load-timing\] \?fixture=lit\.tscn: canvas inserted at no time/);
  });

  it('keeps one load for each frame of the page', async () => {
    const context = fakeContext();
    const lines = [];
    await recordLoadTimingWhenOn(context, ON, (line) => lines.push(line));
    const page = new EventEmitter();
    context.emit('page', page);
    logFrom(page, { at: 20, kind: 'navigate', label: '?folder=demo' });
    logFrom(page, { at: 5, kind: 'navigate', label: '?id=webview', frame: 'a' });
    logFrom(page, { at: 480, kind: 'canvas', frame: 'a' });
    page.emit('close');
    expect(lines.slice(-2)).toEqual([
      '[load-timing] ?folder=demo: canvas inserted at no time, 0 programs drawn, the slowest first draw 0 ms, ' +
        '0 main-thread tasks over 1000 ms, the longest 0 ms',
      '[load-timing] frame a ?id=webview: canvas inserted at 480 ms, 0 programs drawn, the slowest first draw 0 ms, ' +
        '0 main-thread tasks over 1000 ms, the longest 0 ms',
    ]);
  });

  it('marks each line of a frame', async () => {
    const context = fakeContext();
    const lines = [];
    await recordLoadTimingWhenOn(context, ON, (line) => lines.push(line));
    const page = new EventEmitter();
    context.emit('page', page);
    logFrom(page, { at: 480, kind: 'canvas', frame: 'a' });
    expect(lines).toEqual(['[load-timing] frame a 480 ms canvas inserted']);
  });
});

describe('recordPageLoadTimingWhenOn', () => {
  it('installs the recorder on a page already open, as the VS Code window is, and prints its lines', async () => {
    const page = new EventEmitter();
    page.addInitScript = vi.fn(async () => {});
    const lines = [];
    await recordPageLoadTimingWhenOn(page, ON, (line) => lines.push(line));
    logFrom(page, { at: 480, kind: 'canvas', frame: 'a' });
    expect([page.addInitScript.mock.calls.length, lines]).toEqual([
      1,
      ['[load-timing] frame a 480 ms canvas inserted'],
    ]);
  });

  it('installs nothing unless the switch is 1', async () => {
    const page = new EventEmitter();
    page.addInitScript = vi.fn(async () => {});
    await recordPageLoadTimingWhenOn(page, {}, () => {});
    expect(page.addInitScript).not.toHaveBeenCalled();
  });

  it('prints a line it cannot read with the reason', async () => {
    const page = new EventEmitter();
    page.addInitScript = vi.fn(async () => {});
    const lines = [];
    await recordPageLoadTimingWhenOn(page, ON, (line) => lines.push(line));
    page.emit('console', { text: () => `${LOAD_TIMING_PREFIX}{cut` });
    expect(lines[0]).toMatch(/^\[load-timing\] unread line ".*\{cut": /);
  });
});
