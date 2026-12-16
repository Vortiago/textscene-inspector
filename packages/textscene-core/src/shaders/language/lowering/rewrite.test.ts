import { describe, expect, it } from 'vitest';
import { CompileWorkError, spendCompileWork, withCompileWork } from '../compileWork.js';
import type { BlockNode, DeclarationNode, Statement } from '../shaderTree.js';
import { block, declaration, flow } from './nodes.js';
import { rewriteBlock, type StatementRewrite } from './rewrite.js';

const at = { file: 'user.gdshader', line: 1, column: 1 };
const COMPILE_STEPS_AT_MOST = 2 ** 20;

const local = (name: string): DeclarationNode => declaration(name, 'float', undefined, at);

const namesOf = (statements: readonly Statement[]): string[] =>
  statements.map((statement) =>
    statement.kind === 'declaration' ? statement.declarators[0]!.name : statement.kind
  );

const keep: StatementRewrite = (statement) => statement;

describe('rewriteBlock', () => {
  it('keeps a block whose statements the rewrite keeps', () => {
    const body = block([local('a'), local('b')], at);
    expect(rewriteBlock(body, keep)).toEqual(body);
  });

  it('gives an empty block back empty', () => {
    expect(rewriteBlock(block([], at), () => [local('never')]).statements).toEqual([]);
  });

  it('replaces a statement with the statements the rewrite gives, in order', () => {
    const body = block([local('a'), local('b')], at);
    const doubled: StatementRewrite = (statement) =>
      statement.kind === 'declaration' && statement.declarators[0]!.name === 'a'
        ? [local('a1'), local('a2')]
        : statement;
    expect(namesOf(rewriteBlock(body, doubled).statements)).toEqual(['a1', 'a2', 'b']);
  });

  it('drops a statement the rewrite gives an empty list for', () => {
    const body = block([local('a'), local('b')], at);
    const dropA: StatementRewrite = (statement) =>
      statement.kind === 'declaration' && statement.declarators[0]!.name === 'a' ? [] : statement;
    expect(namesOf(rewriteBlock(body, dropA).statements)).toEqual(['b']);
  });

  it('rewrites a nested block', () => {
    const inner = block([local('a')], at);
    const rewritten = rewriteBlock(block([inner], at), (statement) =>
      statement.kind === 'declaration' ? local('renamed') : statement
    );
    expect(namesOf((rewritten.statements[0] as BlockNode).statements)).toEqual(['renamed']);
  });

  it('rewrites the blocks of a control flow statement', () => {
    const branch = flow('FLOW_OP_IF', [], [block([local('a')], at), block([local('b')], at)], at);
    const rewritten = rewriteBlock(block([branch], at), (statement) =>
      statement.kind === 'declaration' ? local('renamed') : statement
    );
    const [then, otherwise] = (rewritten.statements[0] as typeof branch).blocks;
    expect([namesOf(then!.statements), namesOf(otherwise!.statements)]).toEqual([['renamed'], ['renamed']]);
  });

  it('shows a statement to the rewrite after its own blocks are rewritten', () => {
    const seen: string[] = [];
    const inner = block([local('a')], at);
    rewriteBlock(block([inner], at), (statement) => {
      seen.push(statement.kind);
      return statement;
    });
    expect(seen).toEqual(['declaration', 'block']);
  });

  it('refuses a block that takes the compile past its budget', () => {
    const rewrite = () =>
      withCompileWork(() => {
        spendCompileWork(COMPILE_STEPS_AT_MOST - 1, at);
        rewriteBlock(block([local('a'), local('b')], at), keep);
      });
    expect(rewrite).toThrow(CompileWorkError);
  });
});
