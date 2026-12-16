import { describe, expect, it } from 'vitest';
import type { DeclarationNode, FunctionNode } from '../language/shaderTree.js';
import { parseTemplateStage } from '../template/parseTemplate.js';
import { preprocess } from '../template/preprocess.js';
import { expressionsWork, statementWork } from './statementWork.js';

function statementsOf(body: string) {
  const text = `#version 450\nvoid main() {\n${body}\n}\n`;
  const lines = text.split('\n').map((line, index) => ({ text: line, file: 'work.glsl', line: index + 1 }));
  const stage = parseTemplateStage('compute', preprocess(lines));
  const main = stage.declarations.find((part): part is FunctionNode => part.kind === 'function')!;
  return main.body.statements;
}

describe('statementWork', () => {
  it('counts one step for a statement with no expression', () => {
    expect(statementWork(statementsOf('return;')[0]!)).toBe(1);
  });

  it('adds one step for each part of its expression', () => {
    const [declaration] = statementsOf('float x = 1.0 + 2.0;');
    expect(statementWork(declaration!)).toBe(1 + 3);
  });
});

describe('expressionsWork', () => {
  it('counts no step for no expression', () => {
    expect(expressionsWork([])).toBe(0);
  });

  it('counts each part of each expression in the list', () => {
    const [declaration] = statementsOf('float b = 1.0 + 2.0 + 3.0;');
    const { value } = (declaration as DeclarationNode).declarators[0]!;
    expect(expressionsWork([value!, value!])).toBe(2 * 5);
  });
});
