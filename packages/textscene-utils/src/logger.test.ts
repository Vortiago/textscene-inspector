import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  holdWarnings,
  messageOf,
  setLogAdapter,
  warn,
  warnOfCameraFailure,
  type LogAdapter,
  type Warning,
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

describe('holdWarnings', () => {
  /** Runs `run` with its warnings held, and gives what printed and what the caller got. */
  function held(run: () => void) {
    const printed = vi.fn();
    setLogAdapter({ warn: printed } as Partial<LogAdapter> as LogAdapter);
    const got: Warning[] = [];
    const hold = () => holdWarnings(run, (warnings) => got.push(...warnings));
    return { hold, printed, got };
  }

  it('gives the caller each warning of the call, which prints nowhere', () => {
    const { hold, printed, got } = held(() => {
      warn('[Parser] no root', 3);
      warn('[Parser] no parent');
    });
    hold();
    expect(got).toEqual([['[Parser] no root', 3], ['[Parser] no parent']]);
    expect(printed).not.toHaveBeenCalled();
  });

  it('gives the caller what a call that throws warned of, and prints the next warning (error case)', () => {
    const { hold, printed, got } = held(() => {
      warn('[Parser] no root');
      throw new Error('bad section');
    });
    expect(hold).toThrow('bad section');
    warn('[Parser] no parent');
    expect(got).toEqual([['[Parser] no root']]);
    expect(printed).toHaveBeenCalledExactlyOnceWith('[Parser] no parent');
  });

  it('hands a warning the caller prints to the hold around it (edge case)', () => {
    const { hold, printed, got } = held(() =>
      holdWarnings(
        () => warn('[Parser] no root'),
        (warnings) => warnings.forEach((warning) => warn(...warning))
      )
    );
    hold();
    expect(got).toEqual([['[Parser] no root']]);
    expect(printed).not.toHaveBeenCalled();
  });
});
