import { describe, expect, it } from 'vitest';
import { reportedOn } from './eslintGuardHarness.mjs';

const SOURCE = 'packages/textscene-core/src/shaders/template/globalParameters.ts';
const TEST = 'packages/textscene-core/src/shaders/template/globalParameters.test.ts';

describe('shader expression caches', () => {
  it.each([
    'const writes = perObject((part: Expression) => check(part));',
    'export const cached = perObject((key: Expression): boolean => isWrite(key));',
    'let memo = perObject(function (expr: Expression) { return isCall(expr); });',
    'const read = perObject<Expression, boolean>(check);',
    'export default perObject((key: Expression) => check(key));',
  ])('rejects a shared cache in %s', async (code) => {
    expect(await reportedOn(code, SOURCE)).toEqual(['no-restricted-syntax']);
  });

  it.each([
    'function lower() { const read = perObject((item: Expression) => check(item)); }',
    'const lower = () => perObject((item: Expression) => check(item));',
    'const stages = perObject((stage: TemplateStageNode) => lower(stage));',
    'const roots = perObject<FunctionNode, Expression>(findRoot);',
    'const read = perObject((key: FunctionNode): Expression => findRoot(key));',
  ])('accepts %s', async (code) => {
    expect(await reportedOn(code, SOURCE)).toEqual([]);
  });

  it('leaves tests and unrelated expression types alone', async () => {
    const code = 'const memo = perObject((key: Expression) => check(key));';
    for (const file of [TEST, 'packages/textscene-core/src/parser/example.ts'])
      expect(await reportedOn(code, file)).toEqual([]);
  });
});

describe('searching a shader tree', () => {
  it.each([
    '[...everyExpressionIn(body)].some(isCall);',
    '[...everyExpression(expression)].every(isLeaf);',
    '[...everyStatement(body)].find(isReturn);',
    'Array.from(everyExpression(root)).includes(node);',
    'Array.from(everyStatement(block)).findIndex(predicate);',
    '[...everyExpression(owner)].indexOf(node);',
    'expressions.flatMap(e => [...everyExpression(e)]).find(isAtomicAdd);',
    'statements.flatMap(s => Array.from(everyStatement(s))).some(isReturn);',
  ])('reports an eager search in %s', async (code) => {
    expect(await reportedOn(code, SOURCE)).toEqual(['no-restricted-syntax']);
  });

  it.each([
    'someIn(everyExpressionIn(body), isCall);',
    'for (const statement of everyStatement(body)) if (isReturn(statement)) break;',
    'const list = [...everyExpression(root)];',
    'const calls = [...everyExpressionIn(body)].filter(isCall);',
    'Array.from(everyExpression(root), record).some(isCall);',
    '[root, ...everyExpression(child)].some(shouldVisit);',
    '[...other()].some(predicate);',
    'items.flatMap(e => [...other(e)]).some(isReturn);',
    'items.flatMap(e => [...everyExpression(e)].map(record)).find(isAtomicAdd);',
    'items.flatMap(e => [...everyExpression(e)]).filter(isAtomicAdd);',
    '[...everyExpressionIn(body)].map(transform).some(predicate);',
  ])('allows %s', async (code) => {
    expect(await reportedOn(code, SOURCE)).toEqual([]);
  });

  it('also guards code under the node and linter overrides', async () => {
    for (const folder of ['nodes', 'linter']) {
      const file = 'packages/textscene-core/src/' + folder + '/example.ts';
      expect(await reportedOn('[...everyStatement(body)].some(isReturn);', file)).toEqual([
        'no-restricted-syntax',
      ]);
    }
  });

  it('permits assertions in a test to inspect the whole walk', async () => {
    expect(await reportedOn('[...everyStatement(body)].some(isReturn);', TEST)).toEqual([]);
  });
});
