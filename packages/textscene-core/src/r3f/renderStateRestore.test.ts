import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The functions that save and set the renderer's state with no `finally`, each with its reason. */
const RESTORED_OTHERWISE: Record<string, string> = {
  'r3f/instanceLayers/instanceLayers.ts#uploadAgain':
    "It sets the target it read to clear three's current material. It changes no state to restore.",
};

/** Every non-test `.ts` and `.tsx` file under `dir`, relative to `srcDir`. */
function sourceFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const name = `${prefix}${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(resolve(dir, entry.name), `${name}/`);
    return /\.tsx?$/.test(entry.name) && !/\.(?:test|testkit)\.tsx?$/.test(entry.name) ? [name] : [];
  });
}

/** What a function does to the renderer's state, in its own scope: nested functions count apart. */
interface StateUse {
  savesTarget: boolean;
  /** The target goes into a field, so a callee can set it again after the draw: the save owns the restore. */
  savesTargetIntoField: boolean;
  setsTarget: boolean;
  restoresTargetInFinally: boolean;
  savesAutoClear: boolean;
  setsAutoClear: boolean;
  restoresAutoClearInFinally: boolean;
  callsDrawOffscreen: boolean;
}

function emptyUse(): StateUse {
  return {
    savesTarget: false,
    savesTargetIntoField: false,
    setsTarget: false,
    restoresTargetInFinally: false,
    savesAutoClear: false,
    setsAutoClear: false,
    restoresAutoClearInFinally: false,
    callsDrawOffscreen: false,
  };
}

function isFinallyBlock(node: ts.Node): boolean {
  return ts.isTryStatement(node.parent) && node.parent.finallyBlock === node;
}

function callName(node: ts.CallExpression): string | undefined {
  const callee = node.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  return ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
}

/** Whether `node` writes `autoClear`: `x.autoClear = v`, or a key `autoClear` of an object literal. */
function writesAutoClear(node: ts.Node): boolean {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)
    return ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'autoClear';
  if (ts.isShorthandPropertyAssignment(node)) return node.name.text === 'autoClear';
  return ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === 'autoClear';
}

/** Whether `node` reads `autoClear`: `x.autoClear` off the left of an assignment, or a destructure. */
function readsAutoClear(node: ts.Node): boolean {
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent))
    return (node.propertyName ?? node.name).getText() === 'autoClear';
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'autoClear') return false;
  const parent = node.parent;
  return !(ts.isBinaryExpression(parent) && parent.left === node);
}

function isFieldWrite(node: ts.Node): boolean {
  return (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(node.left)
  );
}

function recordUse(node: ts.Node, use: StateUse, isInFinally: boolean): void {
  if (ts.isCallExpression(node)) {
    const name = callName(node);
    if (name === 'getRenderTarget') {
      use.savesTarget = true;
      use.savesTargetIntoField ||= isFieldWrite(node.parent);
    }
    if (name === 'drawOffscreen') use.callsDrawOffscreen = true;
    if (name === 'setRenderTarget') {
      use.setsTarget = true;
      use.restoresTargetInFinally ||= isInFinally;
    }
  }
  if (readsAutoClear(node)) use.savesAutoClear = true;
  if (writesAutoClear(node)) {
    use.setsAutoClear = true;
    use.restoresAutoClearInFinally ||= isInFinally;
  }
}

function stateOf(fn: ts.Node): StateUse {
  const use = emptyUse();
  const visit = (node: ts.Node, isInFinally: boolean): void => {
    if (node !== fn && ts.isFunctionLike(node)) return;
    const inFinally = isInFinally || isFinallyBlock(node);
    recordUse(node, use, inFinally);
    ts.forEachChild(node, (child) => visit(child, inFinally));
  };
  visit(fn, false);
  return use;
}

function isUnrestored(use: StateUse): boolean {
  if (use.callsDrawOffscreen) return false;
  const target =
    (use.savesTargetIntoField || (use.savesTarget && use.setsTarget)) && !use.restoresTargetInFinally;
  const autoClear = use.savesAutoClear && use.setsAutoClear && !use.restoresAutoClearInFinally;
  return target || autoClear;
}

/** The name a function answers to: its declaration, its variable, its method or its property. */
function nameOf(fn: ts.Node): string {
  const named = fn as ts.Node & { name?: ts.Node };
  if (named.name) return named.name.getText();
  const parent = fn.parent;
  if (ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent)) return parent.name.getText();
  return '<anonymous>';
}

/** The functions of `text` that save the renderer's state, set it again and never restore it safely. */
function unrestoredFunctions(text: string): string[] {
  const file = ts.createSourceFile('source.ts', text, ts.ScriptTarget.Latest, true);
  const names: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node) && 'body' in node && node.body && isUnrestored(stateOf(node)))
      names.push(nameOf(node));
    ts.forEachChild(node, visit);
  };
  visit(file);
  return names;
}

describe('the renderer state a function sets', () => {
  it('flags a restore that follows the draw with no finally', () => {
    const bad = `function draw(gl) {
      const previous = gl.getRenderTarget();
      gl.setRenderTarget(target);
      gl.render(scene, camera);
      gl.setRenderTarget(previous);
    }`;
    expect(unrestoredFunctions(bad)).toEqual(['draw']);
  });

  it('flags an autoClear that the draw restores with no finally', () => {
    const bad = `function draw(gl) {
      const { autoClear } = gl;
      gl.autoClear = false;
      gl.render(scene, camera);
      gl.autoClear = autoClear;
    }`;
    expect(unrestoredFunctions(bad)).toEqual(['draw']);
  });

  it('flags a target saved into a field with no restore in a finally', () => {
    const bad = `function drawFrame(pass) {
      pass.frameTarget = pass.gl.getRenderTarget();
      drawSteps(pass);
    }`;
    expect(unrestoredFunctions(bad)).toEqual(['drawFrame']);
  });

  it('passes a restore in a finally', () => {
    const good = `function draw(gl) {
      const previous = gl.getRenderTarget();
      const autoClear = gl.autoClear;
      try {
        gl.autoClear = false;
        gl.setRenderTarget(target);
        gl.render(scene, camera);
      } finally {
        gl.autoClear = autoClear;
        gl.setRenderTarget(previous);
      }
    }`;
    expect(unrestoredFunctions(good)).toEqual([]);
  });

  it('passes a draw through drawOffscreen', () => {
    const good = `function draw(gl) {
      const previous = gl.getRenderTarget();
      drawOffscreen(gl, drawInto, previous);
      gl.setRenderTarget(previous);
    }`;
    expect(unrestoredFunctions(good)).toEqual([]);
  });

  it('reads a nested function apart from the function that holds it', () => {
    const good = `function outer(gl) {
      const previous = gl.getRenderTarget();
      return () => gl.setRenderTarget(previous);
    }`;
    expect(unrestoredFunctions(good)).toEqual([]);
  });
});

// A restore after the draw alone leaves the next frame drawing into the pass's target when it throws.
describe('the source tree', () => {
  const unrestored = sourceFiles(srcDir).flatMap((file) =>
    unrestoredFunctions(readFileSync(resolve(srcDir, file), 'utf8')).map((name) => `${file}#${name}`)
  );

  it('restores the renderer state of every function in a finally', () => {
    expect(unrestored.filter((site) => !(site in RESTORED_OTHERWISE))).toEqual([]);
  });

  it('keeps an exemption only for a function that still needs it', () => {
    expect(Object.keys(RESTORED_OTHERWISE).filter((site) => !unrestored.includes(site))).toEqual([]);
  });
});
