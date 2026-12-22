import { describe, expect, it } from 'vitest';
import { casesCalling } from './exportCases.mjs';

const count = (text, name = 'mix') =>
  casesCalling('src/paint.ts', [name], [{ path: 'src/paint.test.ts', text }]).get(name);

describe('casesCalling', () => {
  it('counts each case that calls the export by its imported name', () => {
    const text = `import { mix } from './paint';
      it('mixes', () => expect(mix(1, 2)).toBe(3));
      it('refuses a string', () => expect(() => mix('a', 2)).toThrow());
      it('keeps zero', () => expect(mix(0, 0)).toBe(0));`;
    expect(count(text)).toBe(3);
  });

  it('leaves out a case that does not call the export', () => {
    const text = `import { mix, blend } from './paint';
      it('mixes', () => expect(mix(1, 2)).toBe(3));
      it('blends', () => expect(blend(1, 2)).toBe(3));`;
    expect(count(text)).toBe(1);
  });

  it('counts a case that calls the export through a helper of the test file', () => {
    const text = `import { mix as combine } from './paint';
      const mixed = (a: number) => combine(a, a);
      it('doubles', () => expect(mixed(1)).toBe(2));
      test('keeps zero', () => expect(mixed(0)).toBe(0));`;
    expect(count(text)).toBe(2);
  });

  it('counts a case that reads the export through a namespace import', () => {
    const text = `import * as paints from './paint.js';
      it('mixes', () => expect(paints.mix(1, 2)).toBe(3));`;
    expect(count(text)).toBe(1);
  });

  it('counts each row of a literal it.each table', () => {
    const text = `import { mix } from './paint';
      it.each([[1, 2], [0, 0], [-1, 1]])('mixes %i and %i', (a, b) => expect(mix(a, b)).toBe(a + b));`;
    expect(count(text)).toBe(3);
  });

  it('counts each row of an it.each template table', () => {
    const text = `import { mix } from './paint';
      it.each\`
        a     | b
        \${1}  | \${2}
        \${0}  | \${0}
      \`('mixes $a and $b', ({ a, b }) => expect(mix(a, b)).toBe(a + b));`;
    expect(count(text)).toBe(2);
  });

  it('counts a case that calls the export from a dynamic import', () => {
    const text = `const { mix } = await import('./paint');
      const paints = await import('./paint.js');
      it('mixes', () => expect(mix(1, 2)).toBe(3));
      it('mixes through the namespace', () => expect(paints.mix(1, 2)).toBe(3));`;
    expect(count(text)).toBe(2);
  });

  it("leaves out a case whose local shares its name with another case's local", () => {
    const text = `import { mix, blend } from './paint';
      it('mixes', () => { const result = mix(1, 2); expect(result).toBe(3); });
      it('blends', () => { const result = blend(1, 2); expect(result).toBe(3); });`;
    expect(count(text)).toBe(1);
  });

  it('leaves out a property that shares its name with the export', () => {
    const text = `import { parse } from './paint';
      it('reads json', () => expect(JSON.parse('1')).toBe(1));
      it('reads a key', () => expect({ parse: 1 }.parse).toBe(1));
      it('parses', () => expect(parse('1')).toBe(1));`;
    expect(count(text, 'parse')).toBe(1);
  });

  it('keeps apart two helpers of one name in two describe blocks', () => {
    const text = `import { mix, blend } from './paint';
      describe('mixing', () => { const run = () => mix(1, 2); it('mixes', () => expect(run()).toBe(3)); });
      describe('blending', () => { const run = () => blend(1, 2); it('blends', () => expect(run()).toBe(3)); });`;
    expect(count(text)).toBe(1);
  });

  it('counts no skipped or todo case', () => {
    const text = `import { mix } from './paint';
      it.skip('mixes', () => expect(mix(1, 2)).toBe(3));
      it.todo('blends', () => expect(mix(1, 2)).toBe(3));
      it('keeps zero', () => expect(mix(0, 0)).toBe(0));`;
    expect(count(text)).toBe(1);
  });

  it('counts each row of an it.each table the test file declares as a constant', () => {
    const text = `import { mix } from './paint';
      const ROWS = [[1, 2], [0, 0], [-1, 1]];
      it.each(ROWS)('mixes %s and %s', (a, b) => expect(mix(a, b)).toBe(a + b));`;
    expect(count(text)).toBe(3);
  });

  it('counts the cases of it.only.each and it.concurrent.each', () => {
    const text = `import { mix } from './paint';
      it.only.each([[1], [2]])('mixes %s', (a) => expect(mix(a, a)).toBe(2 * a));
      it.concurrent.each([[3]])('mixes %s', (a) => expect(mix(a, a)).toBe(2 * a));`;
    expect(count(text)).toBe(3);
  });

  it('counts a case once for each row of the describe.each table around it', () => {
    const text = `import { mix } from './paint';
      describe.each([[1], [2], [3]])('with %s', (a) => {
        it('mixes', () => expect(mix(a, a)).toBe(2 * a));
      });`;
    expect(count(text)).toBe(3);
  });

  it('counts no case in a skipped describe block', () => {
    const text = `import { mix } from './paint';
      describe.skip('mixing', () => { it('mixes', () => expect(mix(1, 2)).toBe(3)); });
      it('keeps zero', () => expect(mix(0, 0)).toBe(0));`;
    expect(count(text)).toBe(1);
  });

  it('counts a case whose value a beforeEach assigns from the export', () => {
    const text = `import { mix } from './paint';
      let mixed: number;
      beforeEach(() => { mixed = mix(1, 2); });
      it('mixes', () => expect(mixed).toBe(3));`;
    expect(count(text)).toBe(1);
  });

  it('leaves out a case that names the export only as a type', () => {
    const text = `import { Mixer } from './paint';
      let mixer: Mixer;
      it('reads', () => expect(mixer).toBeUndefined());`;
    expect(count(text, 'Mixer')).toBe(0);
  });

  it('counts a case whose body is a helper of the test file', () => {
    const text = `import { mix } from './paint';
      const mixes = () => expect(mix(1, 2)).toBe(3);
      it('mixes', mixes);`;
    expect(count(text)).toBe(1);
  });

  it('counts a case that passes a timeout after its body', () => {
    const text = `import { mix } from './paint';
      const TIMEOUT = 5000;
      it('mixes', () => expect(mix(1, 2)).toBe(3), TIMEOUT);`;
    expect(count(text)).toBe(1);
  });

  it('counts a helper body that a timeout follows', () => {
    const text = `import { mix } from './paint';
      const mixes = () => expect(mix(1, 2)).toBe(3);
      it('mixes', mixes, 5000);`;
    expect(count(text)).toBe(1);
  });

  it('leaves out a case whose own local shadows a helper of the test file', () => {
    const text = `import { mix, blend } from './paint';
      const run = () => mix(1, 2);
      it('blends', () => { const run = () => blend(1, 2); expect(run()).toBe(3); });`;
    expect(count(text)).toBe(0);
  });

  it('leaves out a case whose own local shadows the imported name', () => {
    const text = `import { mix } from './paint';
      it('mixes locally', () => { const mix = (a: number) => a; expect(mix(1)).toBe(1); });`;
    expect(count(text)).toBe(0);
  });

  it('counts a case that imports the export dynamically in its own body', () => {
    const text = `it('mixes', async () => {
        const { mix } = await import('./paint');
        expect(mix(1, 2)).toBe(3);
      });
      it('mixes fresh', async () => {
        const fresh = await import('./paint');
        expect(fresh.mix(1, 2)).toBe(3);
      });`;
    expect(count(text)).toBe(2);
  });

  it('leaves out a case that imports the export dynamically but does not call it', () => {
    const text = `it('loads', async () => {
        const { mix } = await import('./paint');
        expect(1).toBe(1);
      });`;
    expect(count(text)).toBe(0);
  });

  it('counts a case whose body is a helper its describe block declares', () => {
    const text = `import { mix } from './paint';
      describe('mixing', () => {
        const mixes = () => expect(mix(1, 2)).toBe(3);
        it('mixes', mixes);
      });`;
    expect(count(text)).toBe(1);
  });

  it('counts a call beside an inner callback whose parameter shares the export name', () => {
    const text = `import { mix } from './paint';
      it('mixes', () => {
        [1].forEach((mix) => expect(mix).toBe(1));
        expect(mix(1, 2)).toBe(3);
      });`;
    expect(count(text)).toBe(1);
  });

  it('leaves out cases that call a describe-level stand-in of the imported name', () => {
    const text = `import { mix } from './paint';
      describe('stand-in', () => {
        const mix = vi.fn();
        it('a', () => mix(1));
        it('b', () => mix(2));
        it('c', () => mix(3));
      });`;
    expect(count(text)).toBe(0);
  });

  it('counts a case that subclasses the exported class', () => {
    const text = `import { Mixer } from './paint';
      class FakeMixer extends Mixer {}
      it('mixes', () => expect(new FakeMixer()).toBeDefined());`;
    expect(count(text, 'Mixer')).toBe(1);
  });

  it('counts an it.each table that is not a literal as enough cases', () => {
    const text = `import { mix } from './paint';
      it.each(Object.entries(TABLE))('mixes %s', (_, value) => expect(mix(value, 0)).toBe(value));`;
    expect(count(text)).toBeGreaterThanOrEqual(3);
  });

  it('counts the cases a loop declares as enough cases', () => {
    const text = `import { mix } from './paint';
      for (const value of VALUES) it(\`mixes \${value}\`, () => expect(mix(value, 0)).toBe(value));`;
    expect(count(text)).toBeGreaterThanOrEqual(3);
  });

  it('counts no case inside a skipped describe.each over an unknown table', () => {
    const text = `import { mix } from './paint';
      describe.skip.each(rows)('with %s', (a) => { it.each(more)('mixes', () => expect(mix(a, a)).toBe(2 * a)); });`;
    expect(count(text)).toBe(0);
  });

  it('counts a conditional case once', () => {
    const text = `import { mix } from './paint';
      it.runIf(IS_LINUX)('mixes', () => expect(mix(1, 2)).toBe(3));`;
    expect(count(text)).toBe(1);
  });

  it('counts a case that a condition may skip once', () => {
    const text = `import { mix } from './paint';
      it.skipIf(IS_WINDOWS)('mixes', () => expect(mix(1, 2)).toBe(3));`;
    expect(count(text)).toBe(1);
  });

  it('multiplies no case by a conditional describe', () => {
    const text = `import { mix } from './paint';
      describe.runIf(IS_LINUX)('linux', () => { it('mixes', () => expect(mix(1, 2)).toBe(3)); });`;
    expect(count(text)).toBe(1);
  });

  it('counts the cases that read a destructured helper', () => {
    const text = `import { mix } from './paint';
      const setup = () => ({ mixed: mix(1, 2) });
      describe('setup', () => {
        const { mixed } = setup();
        it('a', () => expect(mixed).toBe(3));
        it('b', () => expect(mixed).toBeGreaterThan(0));
      });`;
    expect(count(text)).toBe(2);
  });

  it('counts the cases that read a helper a beforeEach destructures', () => {
    const text = `import { mix } from './paint';
      const setup = () => ({ mixed: mix(1, 2) });
      let mixed: number;
      beforeEach(() => { ({ mixed } = setup()); });
      it('a', () => expect(mixed).toBe(3));`;
    expect(count(text)).toBe(1);
  });

  it('counts an it.each table built from a spread as enough cases', () => {
    const text = `import { mix } from './paint';
      it.each([...CASES])('mixes %s', (value) => expect(mix(value, 0)).toBe(value));`;
    expect(count(text)).toBeGreaterThanOrEqual(3);
  });

  it('counts a declared table the file grows as enough cases', () => {
    const text = `import { mix } from './paint';
      const ROWS = [[1]];
      for (const value of VALUES) ROWS.push([value]);
      it.each(ROWS)('mixes %s', (value) => expect(mix(value, 0)).toBe(value));`;
    expect(count(text)).toBeGreaterThanOrEqual(3);
  });

  it('counts the cases beside a skipped describe in a loop', () => {
    const text = `import { mix } from './paint';
      for (const kind of KINDS) describe.skip(kind, () => { it('a', () => mix(1, 2)); });
      it('mixes', () => expect(mix(1, 2)).toBe(3));`;
    expect(count(text)).toBe(1);
  });

  it('counts the cases a helper function declares as enough cases', () => {
    const text = `import { parse } from './paint';
      function itParses(input: string) { it(\`parses \${input}\`, () => parse(input)); }
      itParses('a'); itParses('b'); itParses('c');`;
    expect(count(text, 'parse')).toBeGreaterThanOrEqual(3);
  });

  it('leaves out a method and a renamed key that share the export name', () => {
    const text = `import { parse } from './paint';
      it('a', () => ({ parse() { return 1; } }));
      it('b', () => { const { parse: alias } = obj; return alias; });`;
    expect(count(text, 'parse')).toBe(0);
  });

  it('leaves out a JSX attribute that shares the export name', () => {
    const text = `import { parse } from './paint';
      it('a', () => <X parse={1} />);`;
    const tests = [{ path: 'src/paint.test.tsx', text }];
    expect(casesCalling('src/paint.ts', ['parse'], tests).get('parse')).toBe(0);
  });

  it('reads the it.each table its describe block declares, not a table of the same name elsewhere', () => {
    const text = `import { mix } from './paint';
      describe('one', () => { const ROWS = [[1]]; it.each(ROWS)('mixes %s', (a) => expect(mix(a, a)).toBe(2 * a)); });
      describe('two', () => { const ROWS = [[1], [2], [3], [4]]; it.each(ROWS)('keeps %s', (a) => expect(a).toBe(a)); });`;
    expect(count(text)).toBe(1);
  });

  it('counts no case for a test of another module', () => {
    const text = `import { mix } from '../other/paint';
      it('mixes', () => expect(mix(1, 2)).toBe(3));`;
    expect(count(text)).toBe(0);
  });
});
