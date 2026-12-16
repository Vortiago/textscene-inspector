import { describe, expect, it } from 'vitest';
import { paramNameFindings } from './paramNames.mjs';

function staleParams(text) {
  return paramNameFindings('file.ts', text).map(({ line, message }) => ({ line, message }));
}

describe('paramNameFindings', () => {
  it('fails a @param that names no parameter of its function', () => {
    const text = '/**\n * @param scene the scene\n * @param depth how deep\n */\nfunction draw(scene) {}\n';
    expect(staleParams(text)).toEqual([
      { line: 3, message: '`@param depth` names no parameter of `draw`, which takes scene' },
    ]);
  });

  it('passes a @param for each parameter, with a type, an optional mark or a property path', () => {
    const text =
      '/**\n * @param {Scene} scene\n * @param [depth=1] how deep\n * @param options.mode the mode\n' +
      ' * @param rest the others\n */\nfunction draw(scene, depth, options, ...rest) {}\n';
    expect(staleParams(text)).toEqual([]);
  });

  it('checks an arrow function under its const', () => {
    const text = '/** @param gone - a parameter */\nconst draw = (scene) => scene;\n';
    expect(staleParams(text).map(({ line }) => line)).toEqual([1]);
  });

  it('checks a method', () => {
    const text = 'class Painter {\n  /** @param gone a parameter */\n  draw(scene) {}\n}\n';
    expect(staleParams(text).map(({ line }) => line)).toEqual([2]);
  });

  it('passes any @param name of a function that destructures a parameter, which has no name', () => {
    const text = '/** @param options the options */\nfunction draw({ scene, depth }) {}\n';
    expect(staleParams(text)).toEqual([]);
  });

  it('passes a doc comment with no @param', () => {
    expect(staleParams('/** Draws the scene. */\nfunction draw(scene) {}\n')).toEqual([]);
  });
});
