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
