import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { findRepoRoot } from '../repoRoot.mjs';

const root = findRepoRoot();
const eslint = new ESLint({ cwd: root });
const shaderPath = `${root}/packages/textscene-core/src/shaders/template/compute/scratch.ts`;

async function reports(code, filePath = shaderPath) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((message) => message.fatal || message.ruleId === 'work/no-nested-scan');
}

describe('scans of an outer list inside a loop', () => {
  it('rejects a scan of an outer list in a for-of loop', async () => {
    const code = `
      export function stored(parts: string[], images: string[]) {
        for (const part of parts) if (images.includes(part)) return part;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan', severity: 2 }]);
  });

  it('rejects a scan of an outer list in a per-element callback', async () => {
    const code = `
      export const slots = (count: number[], resources: { slot: number }[]) =>
        count.map((_, slot) => resources.some((resource) => resource.slot === slot));`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of an outer list in a callback over a spread list', async () => {
    const code = `
      export const layers = (images: { name: string }[]) =>
        [...new Set(images.map(({ name }) => name))].flatMap((name) => images.filter((image) => image.name === name));`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of an outer list in a callback a tree visitor runs per statement', async () => {
    const code = `
      import { rewriteFunction } from '../../language/lowering/rewrite.js';
      export const stores = (main: FunctionNode, images: string[]) =>
        rewriteFunction(main, (statement) => (images.indexOf(statement.kind) < 0 ? [] : statement));`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it("allows a scan of each element's own list", async () => {
    const code = `
      export const shared = (globals: { words: string[] }[]) =>
        globals.filter((global) => global.words.includes('shared'));`;
    expect(await reports(code)).toEqual([]);
  });

  it('allows a scan of the entry a pass looks up by its index', async () => {
    const code = `
      export const declared = (names: string[], scopes: string[][]) =>
        names.filter((name, index) => scopes[index]?.includes(name));`;
    expect(await reports(code)).toEqual([]);
  });

  it('rejects a scan of an entry keyed by an element value, which a list can hold many times', async () => {
    const code = `
      export const declared = (names: string[], scopes: Map<string, string[]>) =>
        names.filter((name) => scopes.get(name)?.includes(name));`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of an entry keyed by a for head name that no update steps', async () => {
    const code = `
      export function last(calls: string[], groups: string[][]) {
        for (let i = 0, end = groups.length - 1; i < calls.length; i++) if (groups[end].includes(calls[i])) return i;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('allows a scan of the entry the key of a Map walk selects', async () => {
    const code = `
      export function used(lists: Map<string, string[]>, names: Map<string, string[]>) {
        for (const [key] of lists.entries()) if (names.get(key)?.includes(key)) return key;
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it('rejects a scan of a list chosen by a condition', async () => {
    const code = `
      export function either(calls: string[], useA: boolean, listA: string[], listB: string[]) {
        for (const call of calls) if ((useA ? listA : listB).includes(call)) return call;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of an entry keyed by an imported name, the same entry every pass', async () => {
    const code = `
      import { KIND } from './kinds.js';
      export const kinds = (calls: string[], lists: Map<string, string[]>) =>
        calls.filter((call) => lists.get(KIND)!.includes(call));`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of an entry an inner counted loop selects', async () => {
    const code = `
      export function lanes(calls: string[], images: string[][]) {
        for (const call of calls) for (let lane = 0; lane < 4; lane++) if (images[lane].includes(call)) return call;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of an entry keyed by a body constant that the pass does not set', async () => {
    const code = `
      import { KIND } from './kinds.js';
      export function kinds(calls: string[], lists: Map<string, string[]>) {
        for (const call of calls) {
          const key = KIND;
          if (lists.get(key)!.includes(call)) return call;
        }
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of an entry keyed by a body constant made from the pass value', async () => {
    const code = `
      export function kinds(calls: string[], lists: Map<string, string[]>) {
        for (const call of calls) {
          const key = call.toLowerCase();
          if (lists.get(key)!.includes(call)) return call;
        }
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of an entry keyed by a part of the pass value, which passes can share', async () => {
    const code = `
      export const grouped = (items: { kind: string }[], groups: Map<string, string[]>) =>
        items.filter((item) => groups.get(item.kind)!.includes('x'));`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('allows a scan of the entry a counter selects', async () => {
    const code = `
      export function rows(names: string[], lists: string[][]) {
        for (let row = 0; row < names.length; row++) if (lists[row].includes(names[row])) return row;
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it('rejects a scan of a list the loop grows', async () => {
    const code = `
      export function unique(items: string[]) {
        const seen: string[] = [];
        for (const item of items) if (!seen.includes(item)) seen.push(item);
        return seen;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of a list in capitals that a call grows', async () => {
    const code = `
      const PENDING: string[] = [];
      export const queue = (name: string) => PENDING.push(name);
      export function pending(nodes: string[]) {
        for (const node of nodes) if (PENDING.includes(node)) return node;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of a template a user value fills', async () => {
    const code = `
      export function inKey(xs: string[], a: string, b: string) {
        const key = \`\${a}\${b}\`;
        for (const x of xs) if (key.includes(x)) return x;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of a list an index write grows', async () => {
    const code = `
      export function unique(items: string[]) {
        const seen: string[] = [];
        let count = 0;
        for (const item of items) if (!seen.includes(item)) seen[count++] = item;
        return seen;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan of an entry a tree visitor callback looks up by its shared second parameter', async () => {
    const code = `
      import { mapScoped } from '../../language/lowering/rewrite.js';
      export const hidden = (block: never, params: never, lists: Map<Set<string>, string[]>) =>
        mapScoped(block, params, (expression: { name: string }, names: Set<string>) =>
          lists.get(names)!.includes(expression.name) ? expression : expression);`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('allows a scan of a list the source text fixes', async () => {
    const code = `
      const AXES = ['x', 'y', 'z'];
      export function axes(names: string[]) {
        const sizes = [2, 3, 4];
        for (const name of names) if (AXES.includes(name) || sizes.includes(name.length)) return name;
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it('allows a scan of a typed array sized by a constant', async () => {
    const code = `
      const WORDS = 4;
      const slotWords = new Uint32Array(WORDS);
      export const changed = (places: number[][]) => places.some((place) => slotWords.some((word, at) => word !== place[at]));`;
    expect(await reports(code)).toEqual([]);
  });

  it('allows a scan inside a counted loop to a constant', async () => {
    const code = `
      const MAX_ROUNDS = 8;
      export function settled(next: () => string, known: string[]) {
        for (let round = 0; round < MAX_ROUNDS; round++) if (known.includes(next())) return round;
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it('rejects a scan in a counted loop inside a loop over a user list', async () => {
    const code = `
      export function lanes(calls: string[], images: string[]) {
        for (const call of calls) for (let lane = 0; lane < 4; lane++) if (images.includes(call + lane)) return call;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan inside a counted loop whose step the user sets', async () => {
    const code = `
      export function sampled(points: number[], segments: number) {
        for (let t = 0; t < 1; t += 1 / segments) if (points.includes(t)) return t;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan inside a counted loop whose start the user sets', async () => {
    const code = `
      export function tail(items: string[], known: string[]) {
        for (let i = -items.length; i < 0; i++) if (known.includes(items[items.length + i])) return i;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan inside a counted loop to a parameter named in capitals', async () => {
    const code = `
      export function settled(next: () => string, known: string[], N: number) {
        for (let round = 0; round < N; round++) if (known.includes(next())) return round;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('allows a scan inside a loop over a fixed list', async () => {
    const code = `
      export const storage = (words: string[]) => (['uniform', 'buffer'] as const).find((word) => words.includes(word));`;
    expect(await reports(code)).toEqual([]);
  });

  it('allows a scan of a value each pass assigns', async () => {
    const code = `
      export function marked(next: () => string) {
        let line = next();
        while (line !== '') {
          if (line.includes('#include ')) return line;
          line = next();
        }
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it('allows a scan that resumes where the last pass stopped', async () => {
    const code = `
      export function lines(text: string) {
        let count = 0;
        for (let at = text.indexOf('\\n'); at >= 0; at = text.indexOf('\\n', at + 1)) count++;
        return count;
      }`;
    expect(await reports(code)).toEqual([]);
  });

  it('rejects a scan whose start is the loop counter', async () => {
    const code = `
      export function repeated(list: string[]) {
        for (let i = 0; i < list.length; i++) if (list.indexOf(list[i]!, i + 1) >= 0) return i;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a scan whose start only a global reads', async () => {
    const code = `
      export function found(text: string, names: string[], n: number) {
        for (const name of names) if (text.indexOf(name, Math.max(0, n)) >= 0) return name;
      }`;
    expect(await reports(code)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('allows a find that takes a name, not a callback', async () => {
    const code = `
      export function declared(names: string[], scope: { find(name: string): unknown }) {
        for (const name of names) if (!scope.find(name)) return name;
      }`;
    expect(await reports(code)).toEqual([]);
  });
});

describe('the files the rule reads', () => {
  const code = `
    export function stored(parts: string[], images: string[]) {
      for (const part of parts) if (images.includes(part)) return part;
    }`;

  it('rejects a nested scan in the scene parser', async () => {
    const parserPath = `${root}/packages/textscene-core/src/parser/scratch.ts`;
    expect(await reports(code, parserPath)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('rejects a nested scan in a resource reader', async () => {
    const readerPath = `${root}/packages/textscene-core/src/resources/reading/scratch.ts`;
    expect(await reports(code, readerPath)).toMatchObject([{ messageId: 'nestedScan' }]);
  });

  it('allows a nested scan in a core test', async () => {
    const testPath = `${root}/packages/textscene-core/src/parser/scratch.test.ts`;
    expect(await reports(code, testPath)).toEqual([]);
  });
});
