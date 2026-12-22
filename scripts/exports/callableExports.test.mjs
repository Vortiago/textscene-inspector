import { describe, expect, it } from 'vitest';
import { callableExports } from './callableExports.mjs';

describe('callableExports', () => {
  it('lists each function and class export in source order', () => {
    const text = 'export function draw() {}\nexport const paint = () => 1;\nexport class Painter {}\n';
    expect(callableExports('file.ts', text)).toEqual(['draw', 'paint', 'Painter']);
  });

  it('lists an overloaded function once', () => {
    const overloads = 'export function draw(a: string): void;\nexport function draw(a: number): void;\n';
    expect(callableExports('file.ts', `${overloads}export function draw(a: unknown) {}\n`)).toEqual(['draw']);
  });

  it('names a default function export default', () => {
    const head = 'export function draw() {}\nexport default function paint() {}\n';
    expect(callableExports('file.ts', head)).toEqual(['draw', 'default']);
  });

  it('lists a declared function that a later export clause exports', () => {
    expect(callableExports('file.ts', 'function draw() {}\nexport { draw as paint };\n')).toEqual(['paint']);
  });

  it('leaves out a constant, which holds no behaviour to test', () => {
    expect(
      callableExports('file.ts', 'export const LIMIT = 4;\nexport const draw = function () {};\n')
    ).toEqual(['draw']);
  });

  it('lists a constant that a known wrapper builds around a function', () => {
    const text =
      'export const tableOf = perObject((sfnt) => read(sfnt));\n' +
      'export const NAMES = LIST.map((x) => x.name);\n' +
      'export const BY_KIND = groupedBy(PASSES, (pass) => pass.kind);\n' +
      'export const store = createStore((set) => ({ set }));\n';
    expect(callableExports('file.ts', text)).toEqual(['tableOf']);
  });

  it('lists a component that a wrapper builds through its namespace', () => {
    const text =
      'export const Panel = React.memo(() => null);\nexport const Field = React.forwardRef(() => null);\n';
    expect(callableExports('file.ts', text)).toEqual(['Panel', 'Field']);
  });

  it('lists a default export that a wrapper builds', () => {
    expect(callableExports('file.ts', 'export default memo(() => null);\n')).toEqual(['default']);
  });

  it('leaves out a type, which no test runs', () => {
    expect(callableExports('file.ts', 'export type Scene = {};\nexport interface Node {}\n')).toEqual([]);
  });

  it('leaves out a re-export, which its own file owns', () => {
    expect(callableExports('file.ts', "export { draw } from './draw';\nexport * from './paint';\n")).toEqual(
      []
    );
  });
});
