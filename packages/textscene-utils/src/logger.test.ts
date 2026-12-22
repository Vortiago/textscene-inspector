import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  listenToLog,
  messageOf,
  setLogAdapter,
  warn,
  warnOfCameraFailure,
  type LogAdapter,
} from './logger.js';

afterEach(() => setLogAdapter(null));

describe('messageOf', () => {
  it('reads the message of an Error', () => {
    expect(messageOf(new Error('expected a node, got none'))).toBe('expected a node, got none');
  });

  it('reads a thrown value that is no Error as text', () => {
    expect(messageOf(42)).toBe('42');
  });

  it('reads an Error with no message as empty', () => {
    expect(messageOf(new Error())).toBe('');
  });
});

describe('warnOfCameraFailure', () => {
  it('warns with the message under the editor camera tag', () => {
    const warn = vi.fn();
    setLogAdapter({ warn } as Partial<LogAdapter> as LogAdapter);
    warnOfCameraFailure(new Error('expected a 3D view, got none'));
    expect(warn).toHaveBeenCalledWith('[EditorCamera] expected a 3D view, got none');
  });

  it('logs nothing with no adapter', () => {
    expect(() => warnOfCameraFailure('stage refused')).not.toThrow();
  });
});

describe('listenToLog', () => {
  it('hands the listener each line, with its level and details', () => {
    const listener = vi.fn();
    const stop = listenToLog(listener);

    warn('[Parser] a line', 'a detail');
    stop();

    expect(listener).toHaveBeenCalledWith('warn', '[Parser] a line', ['a detail']);
  });

  it('hands the listener a line no adapter takes (edge case)', () => {
    const listener = vi.fn();
    const stop = listenToLog(listener);

    warn('[Parser] a line');
    stop();

    expect(listener).toHaveBeenCalledOnce();
  });

  it('hands the listener no line after its stop', () => {
    const listener = vi.fn();
    listenToLog(listener)();

    warn('[Parser] a line');

    expect(listener).not.toHaveBeenCalled();
  });
});
