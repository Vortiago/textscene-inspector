import { describe, expect, it } from 'vitest';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isProductionSource, walkSources } from './testing/sourceScan';

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The functions that save and set the renderer's state with no restore on a throw, each with its reason. */
const RESTORED_OTHERWISE: Record<string, string> = {
  'r3f/instanceLayers/instanceLayers.ts#uploadAgain':
    "It sets the target it read to clear three's current material. It changes no state to restore.",
};

/** What a function does to the renderer's state, in its own scope: nested functions count apart. */
interface StateUse {
  savesTarget: boolean;
  /** The target goes into a field, so a callee can set it again after the draw: the save owns the restore. */
  savesTargetIntoField: boolean;
  setsTarget: boolean;
  restoresTargetOnThrow: boolean;
  savesAutoClear: boolean;
  setsAutoClear: boolean;
  restoresAutoClearOnThrow: boolean;
  callsDrawOffscreen: boolean;
}

function emptyUse(): StateUse {
  return {
    savesTarget: false,
    savesTargetIntoField: false,
    setsTarget: false,
    restoresTargetOnThrow: false,
    savesAutoClear: false,
    setsAutoClear: false,
    restoresAutoClearOnThrow: false,
    callsDrawOffscreen: false,
  };
}

/** A `finally`, or a `catch` that restores and rethrows, as a draw that hands its target to a copy does. */
function runsOnThrow(node: ts.Node): boolean {
  if (ts.isCatchClause(node)) return true;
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

function recordUse(node: ts.Node, use: StateUse, isOnThrow: boolean): void {
  if (ts.isCallExpression(node)) {
    const name = callName(node);
    if (name === 'getRenderTarget') {
      use.savesTarget = true;
      use.savesTargetIntoField ||= isFieldWrite(node.parent);
    }
    if (name === 'drawOffscreen') use.callsDrawOffscreen = true;
    if (name === 'setRenderTarget') {
      use.setsTarget = true;
      use.restoresTargetOnThrow ||= isOnThrow;
    }
  }
  if (readsAutoClear(node)) use.savesAutoClear = true;
  if (writesAutoClear(node)) {
    use.setsAutoClear = true;
    use.restoresAutoClearOnThrow ||= isOnThrow;
  }
}

function stateOf(fn: ts.Node): StateUse {
  const use = emptyUse();
  const visit = (node: ts.Node, isOnThrow: boolean): void => {
    if (node !== fn && ts.isFunctionLike(node)) return;
    const onThrow = isOnThrow || runsOnThrow(node);
    recordUse(node, use, onThrow);
    ts.forEachChild(node, (child) => visit(child, onThrow));
  };
  visit(fn, false);
  return use;
}

function isUnrestored(use: StateUse): boolean {
  if (use.callsDrawOffscreen) return false;
  const target =
    (use.savesTargetIntoField || (use.savesTarget && use.setsTarget)) && !use.restoresTargetOnThrow;
  const autoClear = use.savesAutoClear && use.setsAutoClear && !use.restoresAutoClearOnThrow;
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

  it('passes a restore in a catch that rethrows', () => {
    const good = `function draw(gl) {
      const previous = gl.getRenderTarget();
      try {
        gl.setRenderTarget(target);
        gl.render(scene, camera);
      } catch (error) {
        gl.setRenderTarget(previous);
        throw error;
      }
      copyTexels(gl, target.texture, previous);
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
  const unrestored = walkSources([srcDir], isProductionSource)
    .filter(({ source }) => /getRenderTarget|autoClear/.test(source))
    .flatMap(({ file, source }) =>
      unrestoredFunctions(source).map((name) => `${relative(srcDir, file)}#${name}`)
    );

  it('restores the renderer state of every function on a throw', () => {
    expect(unrestored.filter((site) => !(site in RESTORED_OTHERWISE))).toEqual([]);
  });

  it('keeps an exemption only for a function that still needs it', () => {
    expect(Object.keys(RESTORED_OTHERWISE).filter((site) => !unrestored.includes(site))).toEqual([]);
  });
});
