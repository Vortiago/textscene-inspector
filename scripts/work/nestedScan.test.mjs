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

const REPORTED = [{ messageId: 'nestedScan' }];
const ALLOWED = [];

/** Each syntax form a review raised, by what it varies: the loop, the key, the list, the start of a scan. */
const FORMS = [
  ['loop: for-of over a parameter', 'for (const x of xs) if (list.includes(x)) n++;', REPORTED],
  ['loop: for-in over a parameter', 'for (const k in map) if (list.includes(k)) n++;', REPORTED],
  [
    'loop: while to a parameter',
    'let i = 0; while (i < count) { if (list.includes(xs[i])) n++; i++; }',
    REPORTED,
  ],
  ['loop: do-while', 'let i = 0; do { if (list.includes(xs[i])) n++; } while (++i < count);', REPORTED],
  ['loop: filter callback', 'n = xs.filter((x) => list.includes(x)).length;', REPORTED],
  ['loop: reduce callback', 'n = xs.reduce((sum, x) => sum + (list.includes(x) ? 1 : 0), 0);', REPORTED],
  [
    'loop: Array.from callback over a parameter',
    'n = Array.from(xs, (x) => list.includes(x)).length;',
    REPORTED,
  ],
  [
    'loop: Array.from callback over a user count',
    'n = Array.from({ length: count }, (_, i) => list.includes(i)).length;',
    REPORTED,
  ],
  [
    'loop: Array.from callback over a fixed count',
    'n = Array.from({ length: 4 }, (_, i) => list.includes(i)).length;',
    ALLOWED,
  ],
  ['loop: toSorted callback', 'n = xs.toSorted((x, y) => list.indexOf(x) - list.length).length;', REPORTED],
  [
    'key: an Array.from callback index',
    'n = Array.from(xs, (x, i) => lists[i].includes(x)).length;',
    ALLOWED,
  ],
  ['loop: counted to a literal', 'for (let i = 0; i < 4; i++) if (list.includes(xs[i])) n++;', ALLOWED],
  [
    'loop: counted to a const',
    'const MAX = 8; for (let i = 0; i < MAX; i++) if (list.includes(xs[i])) n++;',
    ALLOWED,
  ],
  [
    'loop: counted to a parameter in capitals',
    'for (let i = 0; i < N; i++) if (list.includes(xs[i])) n++;',
    REPORTED,
  ],
  ['loop: counted down to a literal', 'for (let i = 3; i >= 0; i--) if (list.includes(xs[i])) n++;', ALLOWED],
  [
    'loop: counted down to a negative bound',
    'for (let i = 8; i > -1; i -= 2) if (list.includes(xs[i])) n++;',
    ALLOWED,
  ],
  [
    'loop: counted down from a user length',
    'for (let i = xs.length - 1; i >= 0; i--) if (list.includes(xs[i])) n++;',
    REPORTED,
  ],
  [
    'loop: counted away from its bound',
    'for (let i = 0; i < 4; i--) if (list.includes(xs[i])) n++;',
    REPORTED,
  ],
  [
    'loop: counted away from its bound by a negative step',
    'for (let i = 0; i < 4; i += -1) if (list.includes(xs[i])) n++;',
    REPORTED,
  ],
  [
    'loop: counted away from its bound by a negative const',
    'const STEP = -1; for (let i = 0; i < 4; i += STEP) if (list.includes(xs[i])) n++;',
    REPORTED,
  ],
  [
    'loop: counted away from its bound by a negated import',
    'for (let i = 0; i < 4; i += -KIND) if (list.includes(xs[i])) n++;',
    REPORTED,
  ],
  [
    'loop: counted by an imported step',
    'for (let i = 0; i < 4; i += KIND) if (list.includes(xs[i])) n++;',
    ALLOWED,
  ],
  [
    'loop: counted from a user start',
    'for (let i = -count; i < 0; i++) if (list.includes(xs[i])) n++;',
    REPORTED,
  ],
  [
    'loop: counted by a user step',
    'for (let t = 0; t < 1; t += 1 / count) if (list.includes(t)) n++;',
    REPORTED,
  ],
  [
    'loop: counted inside a user loop',
    'for (const x of xs) for (let i = 0; i < 4; i++) if (list.includes(x)) n++;',
    REPORTED,
  ],
  ['loop: over a fixed list', "for (const w of ['a', 'b']) if (list.includes(w)) n++;", ALLOWED],
  ['key: a for counter', 'for (let i = 0; i < xs.length; i++) if (lists[i].includes(xs[i])) n++;', ALLOWED],
  ['key: a callback index', 'n = xs.filter((x, i) => lists[i].includes(x)).length;', ALLOWED],
  [
    'key: the key of an entries() walk',
    'for (const [k] of map.entries()) if (byKey.get(k).includes(k)) n++;',
    ALLOWED,
  ],
  [
    'key: the key of a keys() walk',
    'for (const k of map.keys()) if (byKey.get(k).includes(k)) n++;',
    ALLOWED,
  ],
  ['key: a for-of element value', 'for (const x of xs) if (byKey.get(x).includes(x)) n++;', REPORTED],
  ['key: a part of the element', 'for (const x of xs) if (byKey.get(x.kind).includes(x)) n++;', REPORTED],
  [
    'key: a const made from the element',
    'for (const x of xs) { const k = x.kind; if (byKey.get(k).includes(x)) n++; }',
    REPORTED,
  ],
  [
    'key: an inner counted loop counter',
    'for (const x of xs) for (let i = 0; i < 4; i++) if (lists[i].includes(x)) n++;',
    REPORTED,
  ],
  [
    'key: a for head name no update steps',
    'for (let i = 0, e = 1; i < xs.length; i++) if (lists[e].includes(xs[i])) n++;',
    REPORTED,
  ],
  ['key: an imported constant', 'for (const x of xs) if (byKey.get(KIND).includes(x)) n++;', REPORTED],
  [
    'key: a tree visitor second parameter',
    'mapScoped(block, params, (e, hidden) => byKey.get(hidden).includes(e));',
    REPORTED,
  ],
  ['list: an imported list in lower case', 'for (const x of xs) if (registry.includes(x)) n++;', REPORTED],
  ['list: an imported table in capitals', 'for (const x of xs) if (TABLE.includes(x)) n++;', ALLOWED],
  [
    'list: a const literal',
    "const axes = ['x', 'y']; for (const x of xs) if (axes.includes(x)) n++;",
    ALLOWED,
  ],
  [
    'list: a literal a push grows',
    'const seen = []; for (const x of xs) if (!seen.includes(x)) seen.push(x);',
    REPORTED,
  ],
  [
    'list: a literal an index write grows',
    'const seen = []; let c = 0; for (const x of xs) if (!seen.includes(x)) seen[c++] = x;',
    REPORTED,
  ],
  [
    'list: a literal truncate grows',
    'const seen = []; truncate(seen, 0); for (const x of xs) if (seen.includes(x)) n++;',
    REPORTED,
  ],
  [
    'list: a capitals table a call grows',
    'const PENDING = []; PENDING.push(1); for (const x of xs) if (PENDING.includes(x)) n++;',
    REPORTED,
  ],
  [
    'list: a typed array sized by a const',
    'const W = 4; const words = new Uint32Array(W); for (const x of xs) if (words.includes(x)) n++;',
    ALLOWED,
  ],
  [
    'list: a template with substitutions',
    'const key = `${a}${b}`; for (const x of xs) if (key.includes(x)) n++;',
    REPORTED,
  ],
  [
    'list: a tuple element that holds a user list',
    'const sources = [list, other]; for (const x of xs) if (sources[0].includes(x)) n++;',
    REPORTED,
  ],
  [
    'list: a tuple of fixed lists',
    "const pairs = [['a'], ['b']]; for (const x of xs) if (pairs[0].includes(x)) n++;",
    ALLOWED,
  ],
  [
    'list: chosen by a condition',
    'for (const x of xs) if ((flag ? list : other).includes(x)) n++;',
    REPORTED,
  ],
  ['scan: a global callback', 'for (const x of xs) n += list.filter(Boolean).length;', REPORTED],
  ['scan: a member of a global', 'for (const x of xs) if (list.some(Number.isNaN)) n++;', REPORTED],
  ['scan: a find by undefined', 'for (const x of xs) if (list.find(undefined)) n++;', ALLOWED],
  ['scan: a find by the value of a member', 'for (const x of xs) if (list.find(x.name)) n++;', ALLOWED],
  [
    'list: an Array.from of a user length',
    'for (const x of xs) if (Array.from({ length: list.length }).some((_, i) => i === x)) n++;',
    REPORTED,
  ],
  ['list: a spread of a user list', 'for (const x of xs) if ([...list].includes(x)) n++;', REPORTED],
  ['list: a template filled in place', 'for (const x of xs) if (`${a}${b}`.includes(x)) n++;', REPORTED],
  [
    'list: a typed array a set call writes',
    'const words = new Uint32Array(4); words.set([1]); for (const x of xs) if (words.includes(x)) n++;',
    ALLOWED,
  ],
  ['scan: started from an element', "for (const at of xs) if (text.indexOf('a', at) >= 0) n++;", REPORTED],
  [
    'scan: started from a constant no pass moves',
    'for (const x of xs) { const from = count + 1; if (text.indexOf(x, from) >= 0) n++; }',
    REPORTED,
  ],
  [
    'scan: started from two declarations that read each other',
    'for (const x of xs) { var from = to; var to = from; if (text.indexOf(x, from) >= 0) n++; }',
    REPORTED,
  ],
  [
    'scan: started from a constant made of a moved position',
    "let at = 0; while (at >= 0) { const from = at + 1; at = text.indexOf('a', from); }",
    ALLOWED,
  ],
  [
    'scan: resumed from a computed position',
    "for (let at = text.indexOf('a'); at >= 0; at = text.indexOf('a', at + 1)) n++;",
    ALLOWED,
  ],
  [
    'scan: started from a counter step',
    'for (let i = 0; i < xs.length; i++) if (xs.indexOf(xs[i], i + 1) >= 0) n++;',
    REPORTED,
  ],
  [
    'scan: started from a global',
    'for (const x of xs) if (text.indexOf(x, Math.max(0, count)) >= 0) n++;',
    REPORTED,
  ],
];

describe('every syntax form the reviews raised', () => {
  it.each(FORMS)('%s', async (_form, body, expected) => {
    const code = `
      import { KIND, TABLE, registry, truncate } from './kinds.js';
      import { mapScoped } from '../../language/lowering/rewrite.js';
      declare const N: number;
      export function f(xs: any[], list: any[], other: any[], lists: any[][], byKey: Map<any, any[]>,
        map: Map<any, any>, count: number, text: string, flag: boolean, a: string, b: string,
        block: never, params: never) {
        let n = 0;
        ${body}
        return n;
      }`;
    const messages = await reports(code);
    expect(messages.map(({ messageId }) => ({ messageId }))).toEqual(expected);
  });
});
