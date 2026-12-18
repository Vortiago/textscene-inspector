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
        for (const [index, scope] of scopes.entries()) {
          for (const value of declared.get(scope) ?? []) count += value.length;
          for (const value of nested.get(scope)?.get('name') ?? []) count += value.length;
          for (const slot of slots[index]!) count += slot.length;
        }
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
