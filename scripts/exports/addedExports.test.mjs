import { describe, expect, it } from 'vitest';
import { addedExports } from './addedExports.mjs';

describe('addedExports', () => {
  it('lists a function or class export the head adds', () => {
    const base = 'export function draw() {}\n';
    const head = 'export function draw() {}\nexport const paint = () => 1;\nexport class Painter {}\n';
    expect(addedExports('file.ts', base, head)).toEqual(['paint', 'Painter']);
  });

  it('lists every callable export of a new file', () => {
    const head = 'export function draw() {}\nexport default function paint() {}\n';
    expect(addedExports('file.ts', undefined, head)).toEqual(['draw', 'default']);
  });

  it('lists a declared function that a later export clause exports', () => {
    expect(addedExports('file.ts', '', 'function draw() {}\nexport { draw as paint };\n')).toEqual(['paint']);
  });

  it('leaves out a constant, which holds no behaviour to test', () => {
    expect(
      addedExports('file.ts', '', 'export const LIMIT = 4;\nexport const draw = function () {};\n')
    ).toEqual(['draw']);
  });

  it('leaves out a type, which no test runs', () => {
    expect(addedExports('file.ts', '', 'export type Scene = {};\nexport interface Node {}\n')).toEqual([]);
  });

  it('leaves out a re-export, which its own file owns', () => {
    expect(addedExports('file.ts', '', "export { draw } from './draw';\nexport * from './paint';\n")).toEqual(
      []
    );
  });
});
