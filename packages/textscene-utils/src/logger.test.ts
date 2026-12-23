import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  messageOf,
  setLogAdapter,
  setLogFilter,
  warn,
  warnOfCameraFailure,
  withoutWarnings,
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

describe('withoutWarnings', () => {
  function warnAdapter() {
    const printed = vi.fn();
    setLogAdapter({ warn: printed } as Partial<LogAdapter> as LogAdapter);
    return printed;
  }

  it('gives the result of the call and prints none of its warnings', () => {
    const printed = warnAdapter();
    expect(withoutWarnings(() => (warn('[Parser] no root'), 'scene'))).toBe('scene');
    expect(printed).not.toHaveBeenCalled();
  });

  it('prints the next warning after a call that throws (error case)', () => {
    const printed = warnAdapter();
    const parse = () => {
      warn('[Parser] no root');
      throw new Error('bad section');
    };
    expect(() => withoutWarnings(parse)).toThrow('bad section');
    warn('[Parser] no parent');
    expect(printed).toHaveBeenCalledExactlyOnceWith('[Parser] no parent');
  });

  it('drops the warnings after a call inside it (edge case)', () => {
    const printed = warnAdapter();
    withoutWarnings(() => {
      withoutWarnings(() => warn('[Parser] no root'));
      warn('[Parser] no parent');
    });
    expect(printed).not.toHaveBeenCalled();
  });

  it('hands no dropped warning to the filter, which would wait for its copy (edge case)', () => {
    const filter = vi.fn(() => true);
    setLogFilter(filter);
    withoutWarnings(() => warn('[Parser] no root'));
    setLogFilter(null);
    expect(filter).not.toHaveBeenCalled();
  });
});

describe('setLogFilter', () => {
  afterEach(() => setLogFilter(null));

  it('hands the filter each line, with its level and details', () => {
    const filter = vi.fn(() => true);
    setLogFilter(filter);

    warn('[Parser] a line', 'a detail');

    expect(filter).toHaveBeenCalledWith('warn', '[Parser] a line', ['a detail']);
  });

  it('keeps a line the filter refuses from the adapter', () => {
    const adapter = { warn: vi.fn() } as Partial<LogAdapter> as LogAdapter;
    setLogAdapter(adapter);
    setLogFilter(() => false);

    warn('[Parser] a line');

    expect(adapter.warn).not.toHaveBeenCalled();
  });

  it('hands the adapter a line the filter passes', () => {
    const adapter = { warn: vi.fn() } as Partial<LogAdapter> as LogAdapter;
    setLogAdapter(adapter);
    setLogFilter(() => true);

    warn('[Parser] a line');

    expect(adapter.warn).toHaveBeenCalledWith('[Parser] a line');
  });

  it('hands the filter a line no adapter takes (edge case)', () => {
    const filter = vi.fn(() => true);
    setLogFilter(filter);

    warn('[Parser] a line');

    expect(filter).toHaveBeenCalledOnce();
  });
});
