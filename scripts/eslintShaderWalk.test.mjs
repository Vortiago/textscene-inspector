import { describe, expect, it } from 'vitest';
import { reportedOn } from './eslintGuardHarness.mjs';

const SOURCE = 'packages/textscene-core/src/shaders/template/globalParameters.ts';
const TEST = 'packages/textscene-core/src/shaders/template/globalParameters.test.ts';

describe('searching a shader tree', () => {
  it.each([
    '[...everyExpressionIn(body)].some(isCall);',
    '[...everyExpression(expression)].every(isLeaf);',
    '[...everyStatement(body)].find(isReturn);',
    'Array.from(everyExpression(root)).includes(node);',
    'Array.from(everyStatement(block)).findIndex(predicate);',
    '[...everyExpression(owner)].indexOf(node);',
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
    '[...everyExpressionIn(body)].map(transform).some(predicate);',
  ])('allows %s', async (code) => {
    expect(await reportedOn(code, SOURCE)).toEqual([]);
  });

  it('permits assertions in a test to inspect the whole walk', async () => {
    expect(await reportedOn('[...everyStatement(body)].some(isReturn);', TEST)).toEqual([]);
  });
});
