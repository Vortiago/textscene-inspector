import { describe, expect, it } from 'vitest';
import { staleNameFindings } from './staleNames.mjs';

const BASE =
  "import { paintScene } from './paint';\nfunction draw(scene) {\n  return paintScene(scene);\n}\n";

function staleNamesIn(head, base = BASE) {
  return staleNameFindings('file.ts', base, head).map(({ line, message }) => ({ line, message }));
}

describe('staleNameFindings', () => {
  it('fails a backticked name that the change removed from the code', () => {
    const head = '// `paintScene` draws the scene.\nfunction draw(scene) {\n  return render(scene);\n}\n';
    expect(staleNamesIn(head)).toEqual([
      { line: 1, message: '`paintScene` is no longer in this file: say what the code does now' },
    ]);
  });

  it('fails a bare camelCase name that the change removed from the code', () => {
    const head = '// Hands the scene to paintScene.\nfunction draw(scene) {\n  return render(scene);\n}\n';
    expect(staleNamesIn(head).map(({ line }) => line)).toEqual([1]);
  });

  it('fails a bare PascalCase name that the change removed from the code', () => {
    const base = 'class SceneDrawer {}\nexport const drawer = new SceneDrawer();\n';
    const head = '// Wraps a SceneDrawer.\nexport const drawer = {};\n';
    expect(staleNamesIn(head, base).map(({ line }) => line)).toEqual([1]);
  });

  it.each([
    "@param {import('./paintScene.mjs').Scene} scene",
    '@param {import("./paintScene.mjs").Scene} scene',
    "@import { Scene } from './paintScene.mjs'",
  ])('passes the path of a JSDoc type in "%s", which names a file (edge case)', (tag) => {
    expect(staleNamesIn(`/** ${tag} */\nexport const draw = (scene) => scene;\n`)).toEqual([]);
  });

  it.each([
    ["@typedef {import('./sceneDrawer.mjs').SceneDrawer} SceneDrawer", ''],
    ["@import { SceneDrawer } from './sceneDrawer.mjs'", ''],
    ["@import { SceneDrawer as Drawer } from './sceneDrawer.mjs'", ''],
    ["@typedef {import('./sceneDrawer.mjs').SceneDrawer} SceneDrawer", 'export {};\n'],
  ])('passes a moved name that "%s" declares', (tag, rest) => {
    const base = 'class SceneDrawer {}\n';
    const head = `/** ${tag} */\n\n/** @param {SceneDrawer} drawer */\nexport const draw = (drawer) => drawer;\n${rest}`;
    expect(staleNameFindings('file.mjs', base, head)).toEqual([]);
  });

  it.each(['@param {SceneDrawer} drawer', '@typedef {object} Frame\n * @property {SceneDrawer} drawer\n'])(
    'fails a moved name that only the type in "%s" still names',
    (tag) => {
      const head = `/** ${tag} */\nexport const draw = (drawer) => drawer;\n`;
      expect(staleNameFindings('file.mjs', 'class SceneDrawer {}\n', head)).toHaveLength(1);
    }
  );

  it('passes a name that the type of a parameter declares for a field', () => {
    const head =
      '/** @param {{ frameCount: number }} stats */\nexport const draw = (stats) => send(stats);\n';
    expect(staleNameFindings('file.mjs', 'function draw(frameCount) {}\n', head)).toEqual([]);
  });

  it('passes the parameter that a callback type declares', () => {
    const head =
      '/**\n * @callback OnFrame\n * @param {number} frameCount\n */\nexport const draw = () => send();\n';
    expect(staleNameFindings('file.mjs', 'function draw(frameCount) {}\n', head)).toEqual([]);
  });

  it.each([
    ['@param {object} options', '@param {number} options.frameCount'],
    ['@typedef {object} Frame', '@property {object} stats', '@property {number} stats.frameCount'],
  ])('passes the field that a dotted tag declares below %s', (...tags) => {
    const lines = tags.map((tag) => ` * ${tag}\n`).join('');
    const head = `/**\n${lines} */\n\n// \`frameCount\` starts at 1.\nconst draw = (options) => send(options);\n`;
    expect(staleNamesIn(head, 'function draw({ frameCount }) {}\n')).toEqual([]);
  });

  it('passes a word that only a tag of the base held', () => {
    const base =
      '/**\n * @callback OnFrame\n * @param {number} frameCount\n */\nexport const draw = () => send();\n';
    const head = '// Each `param` of the shader is a uniform.\nexport const draw = () => send();\n';
    expect(staleNamesIn(head, base)).toEqual([]);
  });

  it('fails a removed parameter that a tag still names', () => {
    const head = '/** @param {number} frameCount */\nexport const draw = () => send();\n';
    expect(staleNameFindings('file.mjs', 'function draw(frameCount) {}\n', head)).toHaveLength(1);
  });

  it('fails the name of a JSDoc type that the change removed', () => {
    const base = '/** @typedef {object} SceneDrawer */\n\nexport const draw = () => {};\n';
    const head = '// Wraps a SceneDrawer.\nexport const draw = () => {};\n';
    expect(staleNameFindings('file.mjs', base, head)).toHaveLength(1);
  });

  it.each([
    ...['scripts/paintScene.mjs', 'paintScene.test.ts', '@textscene/core/src/paintScene.tsx'],
    ...['res://paintScene.tres', 'paintScene.gd', 'scene/paintScene.cpp', 'scene/paintScene.h'],
    ...['paintScene.yml'],
  ])('passes the path %s in a comment, which names a file', (path) => {
    const head = `// Draws in the order of ${path}.\nfunction draw(scene) {\n  return render(scene);\n}\n`;
    expect(staleNamesIn(head)).toEqual([]);
  });

  it('fails a removed name before a stop, a slash or a method call (edge case)', () => {
    const comments = [
      'Draws as paintScene.',
      'Draws as paintScene/drawScene do.',
      'Reads paintScene.json() once.',
      'Reads paintScene.width.',
      'Reads paintScene.h.',
    ];
    const head = `${comments.map((text) => `// ${text}\n\n`).join('')}function draw(scene) {}\n`;
    expect(staleNamesIn(head).map(({ line }) => line)).toEqual([1, 3, 5, 7, 9]);
  });

  it('passes a name the code still holds', () => {
    const head =
      '// `paintScene` draws the scene.\nfunction draw(scene) {\n  return paintScene(scene, 1);\n}\n';
    expect(staleNamesIn(head)).toEqual([]);
  });

  it('passes a name the base code never held, such as a Godot class', () => {
    const head = "// Draws as Godot's `CanvasItem` and MeshInstance3D do.\nfunction draw(scene) {}\n";
    expect(staleNamesIn(head)).toEqual([]);
  });

  it('passes the rejected choice of a "`X`, not `Y`" comment', () => {
    const head =
      '// `render`, not `paintScene`: one pass.\nfunction draw(scene) {\n  return render(scene);\n}\n';
    expect(staleNamesIn(head)).toEqual([]);
  });

  it('passes a name the base only called, such as a library method, and never declared', () => {
    const base = 'function draw(target) {\n  return renderer.readPixels(target);\n}\n';
    const head = '// `readPixels` cannot pick a mip.\nfunction draw(target) {\n  return copy(target);\n}\n';
    expect(staleNamesIn(head, base)).toEqual([]);
  });

  it('passes a name a string in the code still holds', () => {
    const head = "// `paintScene` is the step label.\nconst label = 'paintScene';\n";
    expect(staleNamesIn(head)).toEqual([]);
  });
});
