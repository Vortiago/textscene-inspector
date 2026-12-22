import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLogAdapter, warn, type LogAdapter } from '@textscene/utils/logger';
import {
  printWorkerParseWarnings,
  sendParseWarnings,
  withParseWarnings,
  type ParseWarnings,
} from './parseWarnings';

const NO_ROOT: ParseWarnings = { source: 'res://main.tscn', warnings: [['[Parser] no root']] };
const NO_PARENT: ParseWarnings = { source: 'res://main.tscn', warnings: [['[Parser] no parent']] };

let printed: string[] = [];
beforeEach(() => {
  printed = [];
  setLogAdapter({
    warn: (message: string) => void printed.push(message),
  } as Partial<LogAdapter> as LogAdapter);
});
afterEach(() => setLogAdapter(null));

/** A parse on this thread that gives `warnings`. Each test names a file of its own: the module keeps them. */
function parseHere({ source, warnings }: ParseWarnings): void {
  withParseWarnings(source, () => warnings.forEach((warning) => warn(...warning)));
}

function parsesOf(source: string) {
  return {
    noRoot: { ...NO_ROOT, source },
    noParent: { ...NO_PARENT, source },
    clean: { source, warnings: [] },
  };
}

describe('withParseWarnings', () => {
  it('gives the result of the parse and prints its warnings', () => {
    const parse = () => (warn('[Parser] no root'), 'scene');
    expect(withParseWarnings('res://result.tscn', parse)).toBe('scene');
    expect(printed).toEqual(['[Parser] no root']);
  });

  it('prints the warnings of each parse of a file, as after an edit that keeps the fault', () => {
    const { noRoot } = parsesOf('res://edited.tscn');
    parseHere(noRoot);
    parseHere(noRoot);
    expect(printed).toEqual(['[Parser] no root', '[Parser] no root']);
  });
});

describe('printWorkerParseWarnings', () => {
  it('prints nothing for a text this thread parsed first', () => {
    const { noRoot } = parsesOf('res://page-first.tscn');
    parseHere(noRoot);
    printWorkerParseWarnings(noRoot);
    expect(printed).toEqual(['[Parser] no root']);
  });

  it('leaves this thread nothing to print for a text the worker parsed first', () => {
    const { noRoot } = parsesOf('res://worker-first.tscn');
    printWorkerParseWarnings(noRoot);
    parseHere(noRoot);
    expect(printed).toEqual(['[Parser] no root']);
  });

  it('prints each parse of a file that only the worker parses', () => {
    const { noRoot } = parsesOf('res://worker-only.tscn');
    printWorkerParseWarnings(noRoot);
    printWorkerParseWarnings(noRoot);
    expect(printed).toHaveLength(2);
  });

  it('prints the warnings of another text of the file', () => {
    const { noRoot, noParent } = parsesOf('res://other-text.tscn');
    parseHere(noRoot);
    printWorkerParseWarnings(noParent);
    expect(printed).toEqual(['[Parser] no root', '[Parser] no parent']);
  });

  it('prints a warning that came back after a clean text, once (edge case)', () => {
    const { noRoot, clean } = parsesOf('res://came-back.tscn');
    printWorkerParseWarnings(noRoot);
    parseHere(clean);
    parseHere(noRoot);
    printWorkerParseWarnings(noRoot);
    expect(printed).toEqual(['[Parser] no root', '[Parser] no root']);
  });

  it('prints the same warning of two files', () => {
    parseHere(parsesOf('res://one.tscn').noRoot);
    printWorkerParseWarnings(parsesOf('res://two.tscn').noRoot);
    expect(printed).toHaveLength(2);
  });
});

describe('sendParseWarnings', () => {
  it('sends nothing for a parse that warns of nothing, as most do', () => {
    const send = vi.fn();
    const stop = sendParseWarnings(send);
    parseHere(parsesOf('res://clean.tscn').clean);
    stop();
    expect(send).not.toHaveBeenCalled();
  });

  it('hands each parse to the page and prints nothing here, until stopped', () => {
    const { noRoot } = parsesOf('res://sent.tscn');
    const send = vi.fn();
    const stop = sendParseWarnings(send);
    parseHere(noRoot);
    stop();
    expect(send).toHaveBeenCalledExactlyOnceWith(noRoot);
    expect(printed).toEqual([]);
    parseHere(noRoot);
    expect(printed).toEqual(['[Parser] no root']);
  });

  it('sends what a parse warned of before it threw (error case)', () => {
    const { noRoot } = parsesOf('res://thrown.tscn');
    const send = vi.fn();
    const stop = sendParseWarnings(send);
    const parse = () => {
      warn('[Parser] no root');
      throw new Error('unreadable');
    };
    expect(() => withParseWarnings(noRoot.source, parse)).toThrow('unreadable');
    stop();
    expect(send).toHaveBeenCalledExactlyOnceWith(noRoot);
  });
});
