import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { findRepoRoot } from '../repoRoot.mjs';

const root = findRepoRoot();
const eslint = new ESLint({ cwd: root });
const compilePath = `${root}/packages/textscene-core/src/shaders/language/scratch.ts`;

async function reports(code, filePath = compilePath) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter(
    (message) => message.fatal || message.ruleId === 'work/nested-loop-spends-work'
  );
}

describe('a loop over an outer list inside a loop over user input', () => {
  it('rejects a for-of over an outer list that spends no work', async () => {
    const code = `
      export function pairs(calls: string[], functions: string[]) {
        let count = 0;
        for (const call of calls) for (const name of functions) if (call === name) count++;
        return count;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop', severity: 2 }]);
  });

  it('rejects a nested loop that charges a run budget, not the compile budget', async () => {
    const code = `
      import { spendSteps } from '../compute/cpu/frame.js';
      export function pairs(run: never, calls: { position: never }[], functions: string[]) {
        for (const call of calls) for (const name of functions) spendSteps(run, name.length, call.position);
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop' }]);
  });

  it('rejects a nested loop that spends only in its head', async () => {
    const code = `
      import { spendCompileWork } from './compileWork.js';
      export function pairs(calls: { position: never }[], functions: string[]) {
        let count = 0;
        for (const call of calls)
          for (let i = (spendCompileWork(1, call.position), 0); i < functions.length; i++) count += i;
        return count;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop' }]);
  });

  it('rejects a nested loop that spends only in a function its body never calls', async () => {
    const code = `
      import { spendCompileWork } from './compileWork.js';
      export function pairs(calls: { position: never }[], functions: string[]) {
        let count = 0;
        for (const call of calls)
          for (const name of functions) {
            const spend = () => spendCompileWork(1, call.position);
            count += name.length;
          }
        return count;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop' }]);
  });

  it('rejects a counted loop to a length behind a condition', async () => {
    const code = `
      export function cells(calls: string[], wide: boolean, columns: string[], rows: string[]) {
        let count = 0;
        for (const call of calls) for (let i = 0; i < (wide ? columns.length : rows.length); i++) count += call.length;
        return count;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop' }]);
  });

  it('rejects a counted loop to the length of an outer list', async () => {
    const code = `
      export function pairs(calls: string[], functions: string[]) {
        let count = 0;
        for (const call of calls)
          for (let index = 0; index < functions.length; index++) if (call === functions[index]) count++;
        return count;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop' }]);
  });

  it('rejects a forEach over an outer list in a per-element callback', async () => {
    const code = `
      export function pairs(calls: string[], functions: string[], seen: Set<string>) {
        calls.forEach((call) => functions.forEach((name) => seen.add(call + name)));
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop' }]);
  });

  it('rejects a while loop that tests an outer text', async () => {
    const code = `
      export function marks(lines: string[], text: string) {
        let count = 0;
        for (const line of lines) {
          let at = 0;
          while (at < text.length) if (text[at++] === line) count++;
        }
        return count;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop' }]);
  });
});

describe('counted loops whose bound is an outer list', () => {
  it('rejects a reverse loop from the length of an outer list', async () => {
    const code = `
      export function pairs(calls: string[], functions: string[]) {
        let count = 0;
        for (const call of calls)
          for (let index = functions.length - 1; index >= 0; index--) if (call === functions[index]) count++;
        return count;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop' }]);
  });

  it('rejects a loop to a call that reads the length of an outer list', async () => {
    const code = `
      export function pairs(calls: string[], functions: string[], most: number) {
        let count = 0;
        for (const call of calls)
          for (let index = 0; index < Math.min(functions.length, most); index++) if (call === functions[index]) count++;
        return count;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop' }]);
  });

  it('rejects a loop to a constant that holds the length of an outer list', async () => {
    const code = `
      export function pairs(calls: string[], functions: string[]) {
        const total = functions.length;
        let count = 0;
        for (const call of calls) for (let index = 0; index < total; index++) if (call === functions[index]) count++;
        return count;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedLoop' }]);
  });

  it('allows a while loop to an outer number, as a counted loop to it is allowed', async () => {
    const code = `
      export function steps(calls: string[], end: number) {
        let count = 0;
        for (const call of calls) {
          let at = 0;
          while (at < end) at += call.length;
          count += at;
        }
        return count;
      }`;
    expect(await reports(code)).toEqual([]);
  });
});

describe('loops the rule allows', () => {
  it('allows a nested loop that spends compile work each pass', async () => {
    const code = `
      import { spendCompileWork } from './compileWork.js';
      export function pairs(calls: { name: string; position: never }[], functions: string[]) {
        let count = 0;
        for (const call of calls)
          for (const name of functions) {
            spendCompileWork(1, call.position);
            if (call.name === name) count++;
          }
        return count;
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it("allows a loop over each element's own list", async () => {
    const code = `
      export function arguments_(calls: { args: string[] }[]) {
        let count = 0;
        for (const call of calls) for (const arg of call.args) count += arg.length;
        return count;
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it('allows a loop over the entry a pass looks up by its own key', async () => {
    const code = `
      export function values(scopes: string[], declared: Map<string, string[]>, nested: Map<string, Map<string, string[]>>, slots: string[][]) {
        let count = 0;
        for (const [scope] of declared.entries()) {
          for (const value of declared.get(scope) ?? []) count += value.length;
          for (const value of nested.get(scope)?.get('name') ?? []) count += value.length;
        }
        for (const [index] of scopes.entries()) for (const slot of slots[index]!) count += slot.length;
        return count;
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it("allows counted loops to numbers, such as a matrix's columns and rows", async () => {
    const code = `
      export function transposed(matrix: number[], columns: number, rows: number) {
        const out: number[] = [];
        for (let column = 0; column < columns; column++)
          for (let row = 0; row < rows; row++) out[row * columns + column] = matrix[column * rows + row]!;
        return out;
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it('allows a loop over a fixed list inside a loop', async () => {
    const code = `
      const AXES = ['x', 'y', 'z'];
      export function swizzles(names: string[]) {
        let count = 0;
        for (const name of names) for (const axis of AXES) if (name === axis) count++;
        return count;
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it('allows a nested loop outside the compile code', async () => {
    const code = `
      export function pairs(calls: string[], functions: string[]) {
        let count = 0;
        for (const call of calls) for (const name of functions) if (call === name) count++;
        return count;
      }`;
    const scenePath = `${root}/packages/textscene-core/src/shaders/uniforms/scratch.ts`;
    expect(await reports(code, scenePath)).toEqual([]);
  });
});

const REPORTED = [{ messageId: 'nestedLoop' }];
const ALLOWED = [];

/** Each syntax form a review raised, by what it varies: the inner loop, its bound, and where it spends. */
const FORMS = [
  [
    'inner: for-of over an outer list',
    'for (const c of calls) for (const f of fns) n += f.length;',
    REPORTED,
  ],
  [
    'inner: counted to an outer length',
    'for (const c of calls) for (let i = 0; i < fns.length; i++) n += i;',
    REPORTED,
  ],
  [
    'inner: reverse from an outer length',
    'for (const c of calls) for (let i = fns.length - 1; i >= 0; i--) n += i;',
    REPORTED,
  ],
  [
    'inner: bound through Math.min',
    'for (const c of calls) for (let i = 0; i < Math.min(fns.length, 9); i++) n += i;',
    REPORTED,
  ],
  [
    'inner: bound through a const',
    'for (const c of calls) { const total = fns.length; for (let i = 0; i < total; i++) n += i; }',
    REPORTED,
  ],
  [
    'inner: bound behind a condition',
    'for (const c of calls) for (let i = 0; i < (wide ? fns.length : rows.length); i++) n += i;',
    REPORTED,
  ],
  [
    'inner: while to an outer length',
    'for (const c of calls) { let i = 0; while (i < fns.length) i++; n += i; }',
    REPORTED,
  ],
  [
    'inner: while to a number parameter',
    'for (const c of calls) { let i = 0; while (i < end) i++; n += i; }',
    ALLOWED,
  ],
  [
    'inner: forEach over an outer list',
    'for (const c of calls) fns.forEach((f) => { n += f.length; });',
    REPORTED,
  ],
  ['inner: counted to a literal', 'for (const c of calls) for (let i = 0; i < 4; i++) n += i;', ALLOWED],
  ["inner: the element's own list", 'for (const c of calls) for (const a of c.args) n += a.length;', ALLOWED],
  [
    'inner: the entry a counter selects',
    'for (let i = 0; i < calls.length; i++) for (const s of slots[i]) n += s.length;',
    ALLOWED,
  ],
  [
    'spend: compile work in the body',
    'for (const c of calls) for (const f of fns) { spendCompileWork(1, at); n += f.length; }',
    ALLOWED,
  ],
  [
    'spend: lines of a text in the body',
    'for (const c of calls) for (const f of fns) { spendLinesOf(f, at); n += f.length; }',
    ALLOWED,
  ],
  [
    'spend: geometry work in the body',
    'for (const c of calls) for (const f of fns) { spendGeometryWork(1); n += f.length; }',
    ALLOWED,
  ],
  [
    'loop: an Array.from callback over an outer list',
    'for (const c of calls) Array.from(fns, (f) => { n += f.length; });',
    REPORTED,
  ],
  [
    'loop: an Array.from callback over an outer length',
    'for (const c of calls) Array.from({ length: fns.length }, (_, i) => { n += fns[i].length; });',
    REPORTED,
  ],
  [
    'loop: an Array.from callback over an outer length with a type',
    'for (const c of calls) Array.from({ length: fns.length } as ArrayLike<number>, (_, i) => { n += i; });',
    REPORTED,
  ],
  [
    'loop: an Array.from callback over an outer length with a quoted key',
    "for (const c of calls) Array.from({ 'length': fns.length }, (_, i) => { n += i; });",
    REPORTED,
  ],
  [
    'loop: a forEach on an Array.from of an outer length',
    'for (const c of calls) Array.from({ length: fns.length }).forEach((_, i) => { n += i; });',
    REPORTED,
  ],
  [
    'loop: a forEach on an Array.from of a number',
    'for (const c of calls) Array.from({ length: 4 }).forEach((_, i) => { n += i; });',
    ALLOWED,
  ],
  [
    'loop: an Array.from callback over a number',
    'for (const c of calls) Array.from({ length: 4 }, (_, i) => { n += i; });',
    ALLOWED,
  ],
  [
    'length: a spread of an outer list',
    'for (const c of calls) for (const f of [...fns]) n += f.length;',
    REPORTED,
  ],
  [
    'length: a set built of an outer list',
    'for (const c of calls) for (const f of new Set(fns)) n += f.length;',
    REPORTED,
  ],
  [
    'length: a literal of outer names',
    'for (const c of calls) for (const f of [fns, rows]) n += f.length;',
    ALLOWED,
  ],
  [
    'spend: compile work in a per-element callback',
    'for (const c of calls) fns.forEach((f) => { spendCompileWork(1, at); n += f.length; });',
    ALLOWED,
  ],
  [
    'spend: a run budget, not the compile one',
    'for (const c of calls) for (const f of fns) { spendSteps(run, 1, at); n += f.length; }',
    REPORTED,
  ],
  [
    'spend: only in the loop head',
    'for (const c of calls) for (let i = (spendCompileWork(1, at), 0); i < fns.length; i++) n += i;',
    REPORTED,
  ],
  [
    'spend: only in a function the body never calls',
    'for (const c of calls) for (const f of fns) { const s = () => spendCompileWork(1, at); n += f.length; }',
    REPORTED,
  ],
];

describe('every syntax form the reviews raised', () => {
  it.each(FORMS)('%s', async (_form, body, expected) => {
    const code = `
      import { spendCompileWork, spendLinesOf } from './compileWork.js';
      import { spendSteps } from '../compute/cpu/frame.js';
      export function f(calls: any[], fns: string[], rows: string[], slots: string[][], wide: boolean,
        end: number, at: never, run: never) {
        let n = 0;
        ${body}
        return n;
      }`;
    const messages = await reports(code);
    expect(messages.map(({ messageId }) => ({ messageId }))).toEqual(expected);
  });
});
