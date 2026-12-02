import { afterEach, describe, expect, it, vi } from 'vitest';
import { messageOf, setLogAdapter, warnOfCameraFailure, type LogAdapter } from './logger.js';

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
